import 'server-only';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { NativeContext } from '@/lib/native/auth';
import { createSupabaseAdminClient } from '@/lib/supabase/admin.server';
import { weeklyOverview } from '@/lib/weekly/weekly.server';
import { weekStart } from '@/lib/weekly/weeklyShared';
import { SCREEN_TOPIC, screenOnline, screenSettings, type ScreenMode, type ScreenSummary } from './screenShared';
import { whiteboardOrder, whiteboardSanitizeElement, type WhiteboardElement } from '@/lib/whiteboards/whiteboardShared';

/*
 * Ekrany TV (u564). Telewizor otwiera `/ekran` (Sony Bravia — aplikacja Android TV `tv/android`, Samsung — przeglądarka)
 * i paruje się kodem wpisanym w CRM przez administratora. Ekran nie loguje się kontem: zna swój sekret, a serwer czyta za
 * niego dane kluczem serwisowym — tylko to, co ekran ma pokazać (wybrana tablica albo weekly). Migracja 20261226240000.
 */

type Row = Record<string, any>;

export class ScreenError extends Error {
  /** `revoked` — ekran naprawdę odłączony w CRM (tylko wtedy ekran wraca do parowania). */
  constructor(message: string, readonly status = 400, readonly code: 'revoked' | null = null) {
    super(message);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FILE_ID = /^[A-Za-z0-9_-]{1,100}$/;
const PAIR_MINUTES = 10;
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const admin = () => createSupabaseAdminClient();
const PENDING_PER_IP = 3;

/** Adres klienta za proxy (pierwszy z `x-forwarded-for`). */
export function requestIp(request: Request): string {
  return (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || request.headers.get('x-real-ip') || '';
}

/**
 * Opcjonalna lista sieci biura (`SCREEN_ALLOWED_IPS`, np. `83.12.34.56, 10.0.0.*`): gdy ustawiona, strona ekranu
 * działa tylko z tych adresów (także parowanie). Pusta — działa z każdej sieci, a parowanie pilnuje zgodności sieci.
 */
export function screenIpAllowed(ip: string): boolean {
  const list = (process.env.SCREEN_ALLOWED_IPS || '').split(',').map((entry) => entry.trim()).filter(Boolean);
  if (!list.length) return true;
  return list.some((entry) => (entry.endsWith('*') ? ip.startsWith(entry.slice(0, -1)) : ip === entry));
}

/** Krótki opis urządzenia z User-Agent (do potwierdzenia parowania). */
export function screenDevice(agent: string): string {
  if (/MavinciScreen/i.test(agent)) return 'Aplikacja „Ekran Mavinci” (Android TV)';
  if (/Tizen|SMART-TV.*Samsung|SamsungBrowser.*TV/i.test(agent)) return 'Telewizor Samsung (przeglądarka)';
  if (/Android TV|BRAVIA|AFT|GoogleTV/i.test(agent)) return 'Telewizor z Android TV (przeglądarka)';
  if (/Web0S|webOS/i.test(agent)) return 'Telewizor LG (przeglądarka)';
  if (/iPhone|Android.*Mobile/i.test(agent)) return 'Telefon — to raczej nie telewizor';
  if (/iPad|Android/i.test(agent)) return 'Tablet';
  if (/Macintosh|Windows|Linux|CrOS/i.test(agent)) return 'Komputer (przeglądarka)';
  return 'Nieznane urządzenie';
}

function check(error: { message?: string } | null, fallback: string): void {
  if (!error) return;
  console.error('[screens]', error);
  throw new ScreenError(fallback, 500);
}

// ─── Strona ekranu (bez logowania) ─────────────────────────────────────────────────────────────────────────────────────

/** Nowy kod parowania (6 cyfr, 10 minut) — ekran pokazuje go i odpytuje `pairStatus` swoim tokenem. */
export async function screenPairStart(ip: string, agent: string) {
  const db = admin();
  await db.from('display_screens').delete().is('paired_at', null).lt('pair_expires_at', new Date().toISOString());
  const { count } = await db.from('display_screens').select('id', { count: 'exact', head: true }).is('paired_at', null);
  if ((count || 0) > 50) throw new ScreenError('Za dużo oczekujących parowań — spróbuj za kilka minut.', 429);
  if (ip) {
    const { count: fromIp } = await db.from('display_screens').select('id', { count: 'exact', head: true }).is('paired_at', null).eq('pair_ip', ip);
    if ((fromIp || 0) >= PENDING_PER_IP) throw new ScreenError('Za dużo kodów z tej sieci — odczekaj 10 minut.', 429);
  }
  const token = randomBytes(24).toString('hex');
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const expiresAt = new Date(Date.now() + PAIR_MINUTES * 60_000).toISOString();
    const { data, error } = await db.from('display_screens')
      .insert({ pair_code: code, pair_token_hash: sha(token), pair_expires_at: expiresAt, live_key: randomBytes(32).toString('hex'), pair_ip: ip || null, pair_agent: agent.slice(0, 400) || null })
      .select('id').single();
    if (!error && data) return { screenId: String(data.id), token, code, expiresAt };
    if (error && !/duplicate|unique/i.test(error.message || '')) check(error, 'Nie udało się przygotować parowania.');
  }
  throw new ScreenError('Nie udało się przygotować kodu — spróbuj ponownie.', 500);
}

/** Stan parowania: po sparowaniu w CRM ekran raz odbiera swój sekret i klucz kanału. */
export async function screenPairStatus(body: Row) {
  const screenId = String(body.screenId || '');
  const token = String(body.token || '');
  if (!UUID.test(screenId) || !token) throw new ScreenError('Nieprawidłowe parowanie.');
  const db = admin();
  const { data } = await db.from('display_screens').select('id, name, pair_token_hash, pair_expires_at, paired_at, delivery_secret, live_key')
    .eq('id', screenId).maybeSingle();
  if (!data || !data.pair_token_hash || !same(String(data.pair_token_hash), sha(token))) throw new ScreenError('Kod parowania wygasł — odśwież ekran.', 410);
  if (!data.paired_at) {
    if (data.pair_expires_at && Date.parse(String(data.pair_expires_at)) < Date.now()) throw new ScreenError('Kod parowania wygasł — odśwież ekran.', 410);
    return { paired: false };
  }
  if (!data.delivery_secret) throw new ScreenError('Ekran został już sparowany na innym urządzeniu.', 409);
  const secret = String(data.delivery_secret);
  await db.from('display_screens').update({ delivery_secret: null, pair_token_hash: null, pair_code: null, last_seen_at: new Date().toISOString() }).eq('id', screenId);
  return { paired: true, secret, liveKey: String(data.live_key), name: String(data.name) };
}

async function screenRow(body: Row, ip = ''): Promise<Row> {
  const screenId = String(body.screenId || '');
  const secret = String(body.secret || '');
  if (!UUID.test(screenId) || secret.length < 32) throw new ScreenError('Ekran nie jest sparowany.', 401);
  const db = admin();
  // Błąd bazy (np. kolumna z niewgranej jeszcze migracji) to nie odłączenie — ekran ma ponawiać, a nie wracać do parowania.
  let result = await db.from('display_screens').select('id, name, secret_hash, live_key, mode, board_id, week, updated_at, last_seen_at, last_ip, revoked_at, paired_at, settings')
    .eq('id', screenId).maybeSingle();
  if (result.error?.code === '42703') {
    result = await db.from('display_screens').select('id, name, secret_hash, live_key, mode, board_id, week, updated_at, last_seen_at, revoked_at, paired_at')
      .eq('id', screenId).maybeSingle() as typeof result;
  }
  if (result.error) {
    console.error('[screens] row', result.error);
    throw new ScreenError('Chwilowy problem z połączeniem z CRM — ponawiam.', 503);
  }
  const data = result.data as Row | null;
  if (!data || data.revoked_at || !data.paired_at || !data.secret_hash || !same(String(data.secret_hash), sha(secret))) {
    throw new ScreenError('Ekran został odłączony w CRM — sparuj go ponownie.', 401, 'revoked');
  }
  if (!data.last_seen_at || Date.now() - Date.parse(String(data.last_seen_at)) > 60_000 || (ip && ip !== data.last_ip)) {
    await db.from('display_screens').update({ last_seen_at: new Date().toISOString(), ...(ip ? { last_ip: ip } : {}) }).eq('id', screenId);
  }
  return data as Row;
}

/** Lekki stan (co ~10 s): tryb i znacznik zmiany — pełny stan ekran pobiera, gdy znacznik się zmieni. */
export async function screenPing(body: Row, ip = '') {
  const row = await screenRow(body, ip);
  return { name: String(row.name), mode: row.mode as ScreenMode, boardId: row.board_id ?? null, week: row.week ?? null, updatedAt: String(row.updated_at), liveKey: String(row.live_key) };
}

/** Pełny stan: tablica (scena i lista obrazów) albo weekly tygodnia. */
export async function screenState(body: Row) {
  const row = await screenRow(body);
  const base = { name: String(row.name), mode: row.mode as ScreenMode, updatedAt: String(row.updated_at), liveKey: String(row.live_key), settings: screenSettings(row.settings) };
  const db = admin();
  if (row.mode === 'whiteboard' && row.board_id) {
    const [{ data: board }, { data: files }] = await Promise.all([
      db.from('whiteboards').select('id, title, elements, app_state, archived_at').eq('id', row.board_id).maybeSingle(),
      db.from('whiteboard_files').select('file_id').eq('board_id', row.board_id),
    ]);
    if (board && !board.archived_at) {
      return {
        ...base,
        board: {
          id: String(board.id), title: String(board.title), elements: Array.isArray(board.elements) ? whiteboardOrder((board.elements as WhiteboardElement[]).map(whiteboardSanitizeElement)) : [],
          appState: board.app_state || {}, files: ((files || []) as Row[]).map((file) => String(file.file_id)),
        },
      };
    }
    return { ...base, mode: 'idle' as ScreenMode };
  }
  if (row.mode === 'weekly') {
    const params = new URLSearchParams(row.week ? { week: String(row.week) } : {});
    const ctx = { supabase: db, employee: { id: '', authUserId: '', name: '', surname: '', role: 'screen', accessLevel: '', permissions: [], financeScope: '', isAdmin: false }, client: 'web' } as unknown as NativeContext;
    return { ...base, weekly: await weeklyOverview(ctx, params, { forScreen: true }) };
  }
  return base;
}

export async function screenFile(body: Row) {
  const row = await screenRow(body);
  const fileId = String(body.fileId || '');
  if (row.mode !== 'whiteboard' || !row.board_id || !FILE_ID.test(fileId)) throw new ScreenError('Brak obrazu.', 404);
  const { data } = await admin().from('whiteboard_files').select('file_id, mime_type, data_url, created_at').eq('board_id', row.board_id).eq('file_id', fileId).maybeSingle();
  if (!data) throw new ScreenError('Brak obrazu.', 404);
  return { file: { id: data.file_id, mimeType: data.mime_type, dataURL: data.data_url, created: Date.parse(String(data.created_at)) || Date.now() } };
}

/**
 * Sygnał dla telewizora z serwera (REST Realtime, klucz serwisowy) — ekran od razu wczytuje nowy stan. Dzięki temu
 * przełączenie z aplikacji na Maca (bez kanału Realtime) działa tak samo szybko jak z CRM; bez sygnału ekran i tak
 * odświeża się sam (co ~10 s stan, co minutę weekly).
 */
export async function screenSignal(liveKeys: string[], event: 'control' | 'weekly'): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const keys = Array.from(new Set(liveKeys.filter(Boolean)));
  if (!url || !key || !keys.length) return;
  try {
    await fetch(`${url.replace(/\/$/, '')}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: keys.map((liveKey) => ({ topic: SCREEN_TOPIC(liveKey), event, payload: { at: Date.now() }, private: true })) }),
      signal: AbortSignal.timeout(3000),
    });
  } catch (error) {
    console.warn('[screens] sygnał dla ekranu', error);
  }
}

/** Ekrany pokazujące weekly — po zmianie celów, kroków albo notatek (z CRM i z aplikacji). */
export async function signalWeeklyScreens(): Promise<void> {
  const { data } = await admin().from('display_screens').select('live_key').eq('mode', 'weekly').not('paired_at', 'is', null).is('revoked_at', null);
  await screenSignal(((data || []) as Row[]).map((row) => String(row.live_key)), 'weekly');
}

// ─── CRM: lista, parowanie, przełączanie ──────────────────────────────────────────────────────────────────────────────

async function requireActive(ctx: NativeContext) {
  const { data } = await ctx.supabase.rpc('is_active_employee');
  if (data !== true) throw new ScreenError('Brak dostępu do ekranów.', 403);
}

function summary(row: Row, boards: Map<string, string>): ScreenSummary {
  return {
    id: String(row.id), name: String(row.name), mode: row.mode as ScreenMode, boardId: row.board_id ?? null,
    boardTitle: row.board_id ? boards.get(String(row.board_id)) || null : null, week: row.week ?? null, liveKey: String(row.live_key),
    lastSeenAt: row.last_seen_at ?? null, online: screenOnline(row.last_seen_at ?? null), lastIp: row.last_ip ?? null, settings: screenSettings(row.settings),
  };
}

export async function screensList(ctx: NativeContext) {
  await requireActive(ctx);
  const db = admin();
  let { data, error } = await db.from('display_screens').select('id, name, mode, board_id, week, live_key, last_seen_at, last_ip, settings')
    .not('paired_at', 'is', null).is('revoked_at', null).order('name');
  if (error?.code === '42703') {
    // Baza bez migracji ustawień / adresu ekranu — lista działa, bez tych pól.
    ({ data, error } = await db.from('display_screens').select('id, name, mode, board_id, week, live_key, last_seen_at')
      .not('paired_at', 'is', null).is('revoked_at', null).order('name') as any);
  }
  check(error, 'Nie udało się pobrać ekranów.');
  const rows = (data || []) as Row[];
  const boardIds = Array.from(new Set(rows.map((row) => row.board_id).filter(Boolean)));
  const boards = new Map<string, string>();
  if (boardIds.length) {
    const { data: titles } = await db.from('whiteboards').select('id, title').in('id', boardIds);
    for (const board of (titles || []) as Row[]) boards.set(String(board.id), String(board.title));
  }
  return { screens: rows.map((row) => summary(row, boards)), canManage: ctx.employee.isAdmin };
}

/** Ekrany pokazujące tablicę (edytor przekazuje im zmiany na żywo) — tylko dla osób z dostępem do tablicy. */
export async function screensForBoard(ctx: NativeContext, boardId: string) {
  if (!UUID.test(boardId)) throw new ScreenError('Nieprawidłowa tablica.');
  const { data: allowed } = await ctx.supabase.rpc('can_access_whiteboard', { p_board: boardId });
  if (allowed !== true) return { screens: [] };
  const { data } = await admin().from('display_screens').select('id, name, live_key')
    .eq('mode', 'whiteboard').eq('board_id', boardId).not('paired_at', 'is', null).is('revoked_at', null);
  return { screens: ((data || []) as Row[]).map((row) => ({ id: String(row.id), name: String(row.name), liveKey: String(row.live_key) })) };
}

async function pendingByCode(ctx: NativeContext, body: Row): Promise<Row> {
  if (!ctx.employee.isAdmin) throw new ScreenError('Ekrany paruje administrator.', 403);
  const code = String(body.code || '').replace(/\D/g, '');
  if (code.length !== 6) throw new ScreenError('Wpisz 6-cyfrowy kod z ekranu.');
  const { data } = await admin().from('display_screens').select('id, pair_expires_at, paired_at, pair_ip, pair_agent').eq('pair_code', code).maybeSingle();
  if (!data || data.paired_at || (data.pair_expires_at && Date.parse(String(data.pair_expires_at)) < Date.now())) {
    throw new ScreenError('Nie ma ekranu z takim kodem albo kod wygasł — sprawdź kod na ekranie.', 404);
  }
  return data as Row;
}

/**
 * Co to za ekran, zanim administrator go sparuje: urządzenie i czy jest w tej samej sieci co administrator.
 * Chroni przed podsunięciem kodu z cudzego urządzenia („wpisz mi ten kod”) — taki ekran widziałby nasze tablice.
 */
export async function screenPreview(ctx: NativeContext, body: Row, adminIp: string) {
  const row = await pendingByCode(ctx, body);
  const ip = row.pair_ip ? String(row.pair_ip) : '';
  return { device: screenDevice(String(row.pair_agent || '')), ip: ip || null, sameNetwork: Boolean(ip && adminIp && ip === adminIp) };
}

/** Parowanie kodem z ekranu — administrator; ekran z innej sieci tylko po wyraźnym potwierdzeniu. */
export async function screenPair(ctx: NativeContext, body: Row, adminIp: string) {
  const row = await pendingByCode(ctx, body);
  const name = String(body.name || '').trim().slice(0, 80) || 'Ekran';
  const ip = row.pair_ip ? String(row.pair_ip) : '';
  if (!(ip && adminIp && ip === adminIp) && body.otherNetwork !== true) {
    throw new ScreenError('Ten ekran jest w innej sieci niż Ty. Paruj, stojąc przy telewizorze w tej samej sieci (Wi-Fi firmy), albo potwierdź, że to na pewno nasz ekran.', 409);
  }
  const secret = randomBytes(32).toString('hex');
  const { error } = await admin().from('display_screens').update({
    name, secret_hash: sha(secret), delivery_secret: secret, paired_at: new Date().toISOString(), paired_by: ctx.employee.id,
    mode: 'idle', updated_by: ctx.employee.id, updated_at: new Date().toISOString(),
  }).eq('id', row.id);
  check(error, 'Nie udało się sparować ekranu.');
  return { id: String(row.id) };
}

/** Co pokazuje ekran: tablica (z dostępem do niej), weekly tygodnia albo wygaszacz. */
export async function screenShow(ctx: NativeContext, body: Row) {
  await requireActive(ctx);
  const id = String(body.id || '');
  if (!UUID.test(id)) throw new ScreenError('Nieprawidłowy ekran.');
  const mode: ScreenMode = body.mode === 'whiteboard' ? 'whiteboard' : body.mode === 'weekly' ? 'weekly' : 'idle';
  const patch: Row = { mode, board_id: null, week: null, updated_by: ctx.employee.id, updated_at: new Date().toISOString() };
  if (mode === 'whiteboard') {
    const boardId = String(body.boardId || '');
    if (!UUID.test(boardId)) throw new ScreenError('Wybierz tablicę.');
    const { data: allowed } = await ctx.supabase.rpc('can_access_whiteboard', { p_board: boardId });
    if (allowed !== true) throw new ScreenError('Nie masz dostępu do tej tablicy.', 403);
    patch.board_id = boardId;
  }
  if (mode === 'weekly') patch.week = /^\d{4}-\d{2}-\d{2}$/.test(String(body.week || '')) ? weekStart(String(body.week)) : null;
  const { data, error } = await admin().from('display_screens').update(patch).eq('id', id).not('paired_at', 'is', null).is('revoked_at', null).select('live_key');
  check(error, 'Nie udało się przełączyć ekranu.');
  if (!data?.length) throw new ScreenError('Nie znaleziono ekranu.', 404);
  await screenSignal([String(data[0].live_key)], 'control');
  return { ok: true, liveKey: String(data[0].live_key) };
}

export async function screenRename(ctx: NativeContext, body: Row) {
  if (!ctx.employee.isAdmin) throw new ScreenError('Ekrany zmienia administrator.', 403);
  const id = String(body.id || '');
  const name = String(body.name || '').trim().slice(0, 80);
  if (!UUID.test(id) || !name) throw new ScreenError('Podaj nazwę ekranu.');
  const { error } = await admin().from('display_screens').update({ name }).eq('id', id);
  check(error, 'Nie udało się zmienić nazwy ekranu.');
  return { ok: true };
}

/** Ustawienia ekranu (administrator): przewijanie list weekly; ekran wczytuje je od razu (zmiana znacznika). */
export async function screenSaveSettings(ctx: NativeContext, body: Row) {
  if (!ctx.employee.isAdmin) throw new ScreenError('Ustawienia ekranu zmienia administrator.', 403);
  const id = String(body.id || '');
  if (!UUID.test(id)) throw new ScreenError('Nieprawidłowy ekran.');
  const settings = screenSettings(body.settings);
  const { data, error } = await admin().from('display_screens')
    .update({ settings, updated_by: ctx.employee.id, updated_at: new Date().toISOString() }).eq('id', id).select('live_key').maybeSingle();
  check(error, 'Nie udało się zapisać ustawień ekranu.');
  if (data?.live_key) await screenSignal([String(data.live_key)], 'control');
  return { ok: true, settings, liveKey: data?.live_key ? String(data.live_key) : null };
}

/** Odłączenie ekranu: sekret i klucz kanału przestają działać (ekran wraca do parowania). */
export async function screenRemove(ctx: NativeContext, body: Row) {
  if (!ctx.employee.isAdmin) throw new ScreenError('Ekrany odłącza administrator.', 403);
  const id = String(body.id || '');
  if (!UUID.test(id)) throw new ScreenError('Nieprawidłowy ekran.');
  const { error } = await admin().from('display_screens').update({ revoked_at: new Date().toISOString(), secret_hash: null, delivery_secret: null }).eq('id', id);
  check(error, 'Nie udało się odłączyć ekranu.');
  return { ok: true };
}
