import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { NativeContext } from './auth';
import { websiteAccess } from './website';
import { createSupabaseAdminClient } from '@/lib/supabase/admin.server';
import { check, employeeNames, fail, isUuid, text, type Row } from '@/lib/social/socialCommon.server';
import { regionSlug } from '@/lib/SEO/regions';
import { pagePriority, plural, type PageDemand, type PriorityContext, type PriorityStatus } from '@/lib/SEO/indexPriority';
import {
  DAILY_LIMIT, googleAccessFor, googleOf, hostKey, inspectUrls, loadIndexState, pathOf, seoSite, seoSites, statusOf, time, warsawDay,
  type SeoSite, type SeoUrl, type SeoUrlStatus,
} from './websiteSeo.server';

/*
 * SEO i indeksowanie → „Harmonogram zgłoszeń do Google” (u349). Google przyjmuje ok. 10 próśb o zindeksowanie dziennie
 * (Search Console → „Sprawdź adres URL” → „Poproś o zindeksowanie”; dla zwykłych stron nie ma tego w API — Indexing API jest
 * tylko dla ofert pracy i transmisji na żywo). Codziennie o wybranej godzinie (pg_cron → `/bridge/website/seo-worker`):
 *  1. zgłoszone wcześniej strony — sprawdzenie w Google (URL Inspection API), czy są już w indeksie,
 *  2. kolejka: adresy z map strony, które nie są w indeksie albo zmieniły się po pobraniu przez Google, ułożone według
 *     znaczenia dla ruchu (`src/lib/SEO/indexPriority.ts`: strona główna, Olsztyn i region, główne oferty, duże rynki,
 *     popyt z Search Console, stan strony),
 *  3. pierwsze pozycje kolejki — sprawdzenie w Google (zindeksowane wypadają, wchodzą następne), aż lista dnia jest pewna,
 *  4. lista dnia (`seo_index_batches`) i powiadomienie do osób z harmonogramu.
 * Strony, którym zgłoszenie nie pomoże (blokada w robots.txt, noindex, Google uznał je za kopię innej strony tej domeny, błąd
 * pobrania po zgłoszeniu, brak indeksu mimo 3 zgłoszeń) — osobno, „Błędy i problemy”, z opisem, co się stało. Strona, którą
 * Google uznał za kopię obcej domeny (u479: zwykle po pobraniu strony błędu albo pustej strony — treść nie ma tu znaczenia),
 * idzie do kolejki z opisem; błąd dopiero, gdy Google pobierze ją po zgłoszeniu i nadal wskaże obcą domenę. Strona zgłoszona
 * ponad 2 tygodnie temu, a wciąż poza indeksem — wraca do kolejki z niższą wagą (najwyżej 3 zgłoszenia od ostatniej zmiany strony).
 * Dziennik (u351, `seo_index_events`): zgłoszenia, strony w indeksie, błędy stron (i ich ustąpienie), błędy sprawdzania w Google
 * (harmonogram idzie dalej), nieudane listy i fazy: active → submitted (wszystko zgłoszone, czekamy na Google) → done
 * (indeksowanie zakończone — powiadomienie z podsumowaniem; harmonogram czuwa i wraca sam przy nowych lub zmienionych stronach).
 * Każda strona marki (mavinci.pl, eventrulers.pl, nastrojowo-event.pl…) to osobna właściwość Search Console z własnym
 * limitem — osobny harmonogram, lista dnia i powiadomienie (u350); kolejność stron marek — `pagePriority` w trybie ogólnym.
 */

const FRESH_MS = 7 * 86_400_000;
const REQUEUE_MS = 14 * 86_400_000;
const RECHECK_LIMIT = 20;
const INSPECT_LIMIT = 60;
const PREPARING_MS = 15 * 60_000;
const PLAN_DAYS = 7;
const DEMAND_LIMIT = 800;
const MAX_REQUESTS = 3;
const EVENT_DAYS = 180;
const ELIGIBLE: SeoUrlStatus[] = ['new', 'changed', 'stale', 'problem', 'unknown'];
/** Błąd pobrania strony przez Google (URL Inspection API → pageFetchState). */
const FETCH_ERRORS: Record<string, string> = {
  NOT_FOUND: 'błąd 404 — strona nie istnieje', SOFT_404: 'pusta strona (soft 404)', SERVER_ERROR: 'błąd serwera (5xx)',
  ACCESS_DENIED: 'brak dostępu (401)', ACCESS_FORBIDDEN: 'brak dostępu (403)', BLOCKED_4XX: 'błąd 4xx', REDIRECT_ERROR: 'błąd przekierowania',
  BLOCKED_ROBOTS_TXT: 'blokada w robots.txt', INVALID_URL: 'nieprawidłowy adres',
};

export type SeoPlanItem = {
  url: string; path: string; label: string; reason: string; score: number; status: string;
  /** Zgłoszona dziś (dzień w czasie polskim). */
  done: boolean;
  /** Już w indeksie Google (aktualna wersja). */
  indexed: boolean;
  requestedAt: string | null;
  /** Błędy i problemy: od kiedy (pierwszy zapis w dzienniku albo ostatnie sprawdzenie w Google). */
  since?: string | null;
};
export type SeoPhase = 'active' | 'submitted' | 'done';
type Summary = { total: number; indexed: number; waiting: number; queue: number; errors: number };
type Candidate = { item: SeoUrl; status: PriorityStatus; score: number; label: string; reason: string };
type StoredItem = { url: string; path: string; label: string; reason: string; score: number; status: string };
type Settings = { enabled: boolean; dailyLimit: number; sendHour: number; notifyEmployeeIds: string[]; phase: SeoPhase; phaseAt: string | null };
type GoogleAccess = { accessToken: string; siteUrl: string };
/** „2026-12-03” + n dni. */
const addDays = (day: string, days: number) => {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, date + days)).toISOString().slice(0, 10);
};

function settingsOf(row: Row | null): Settings {
  const ids = Array.isArray(row?.notify_employee_ids) ? (row?.notify_employee_ids as unknown[]) : [];
  return {
    enabled: row?.enabled === true,
    dailyLimit: Math.min(12, Math.max(1, Number(row?.daily_limit) || DAILY_LIMIT)),
    sendHour: Math.min(14, Math.max(8, Number(row?.send_hour) || 9)),
    notifyEmployeeIds: ids.filter(isUuid).map((id) => id.toLowerCase()),
    phase: row?.phase === 'submitted' || row?.phase === 'done' ? row.phase : 'active',
    phaseAt: text(row?.phase_at) || null,
  };
}

/** Harmonogram domeny; bez wiersza — domyślny (wyłączony, 9:00, 10 stron). */
async function loadSettings(client: SupabaseClient, site: string): Promise<Settings> {
  const { data, error } = await client.from('seo_index_settings').select('enabled, daily_limit, send_hour, notify_employee_ids, phase, phase_at')
    .eq('site', site).maybeSingle();
  check(error, 'Nie udało się pobrać harmonogramu zgłoszeń.');
  return settingsOf(data as Row | null);
}

/** Slug miasta → slug województwa (miasta stron ofert mavinci.pl). */
async function cityRegions(client: SupabaseClient): Promise<Map<string, string>> {
  const { data } = await client.from('schema_org_places').select('locality, region').eq('is_global', true).eq('is_active', true);
  return new Map(((data || []) as Row[]).map((row) => [regionSlug(text(row.locality)), regionSlug(text(row.region))]));
}

/** Tytuły poradników i realizacji mavinci.pl według ścieżki (nazwa na liście zamiast adresu); błąd — bez tytułów. */
async function pageTitles(client: SupabaseClient): Promise<Map<string, string>> {
  const [articles, projects] = await Promise.all([
    client.from('site_articles').select('slug, title').eq('status', 'published'),
    client.from('portfolio_projects').select('slug, title').not('slug', 'is', null),
  ]);
  const titles = new Map<string, string>();
  for (const row of (articles.data || []) as Row[]) if (text(row.slug) && text(row.title)) titles.set(`/poradniki/${text(row.slug)}`, text(row.title));
  for (const row of (projects.data || []) as Row[]) if (text(row.slug) && text(row.title)) titles.set(`/portfolio/${text(row.slug)}`, text(row.title));
  return titles;
}

/** Dziennik domeny (180 dni): zgłoszenia stron (bez cofniętych), otwarte błędy stron i ostatnie zdarzenia. */
type EventLog = { requests: Map<string, number[]>; openErrors: Map<string, Row>; recent: Row[] };

async function loadEvents(client: SupabaseClient, site: string): Promise<EventLog> {
  const since = new Date(Date.now() - EVENT_DAYS * 86_400_000).toISOString();
  const { data, error } = await client.from('seo_index_events').select('id, created_at, created_by, kind, url, message, resolved_at')
    .eq('site', site).gte('created_at', since).order('created_at', { ascending: false }).limit(5000);
  check(error, 'Nie udało się pobrać dziennika harmonogramu.');
  const newest = (data || []) as Row[];
  const requests = new Map<string, number[]>();
  const openErrors = new Map<string, Row>();
  for (const row of [...newest].reverse()) {
    const url = text(row.url);
    if (row.kind === 'request') requests.set(url, [...(requests.get(url) || []), time(text(row.created_at))]);
    if (row.kind === 'request_undo') requests.set(url, (requests.get(url) || []).slice(0, -1));
    if (row.kind === 'page_error' && !row.resolved_at) openErrors.set(url, row);
  }
  return { requests, openErrors, recent: newest.slice(0, 40) };
}

/** Zgłoszenia strony od jej ostatniej zmiany (lastmod z mapy strony; bez daty — wszystkie z dziennika). */
const submissionsOf = (item: SeoUrl, log: EventLog) => (log.requests.get(item.url) || []).filter((at) => at >= time(item.lastmod)).length;

/** Data ISO z milisekundami (Mac czyta ułamki sekund do 3 cyfr); brak albo błędna — null. */
const isoOrNull = (value: string | null | undefined) => {
  const at = time(value);
  return at ? new Date(at).toISOString() : null;
};

/** „3.12.2026” (czas polski). */
const plDay = (value: string | null | undefined) => (value ? new Date(value).toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw' }) : '');

/**
 * Obca domena, którą Google wybrał jako oryginał strony (adres kanoniczny Google na innej domenie niż strona, np.
 * „www.747live.bet”) — nazwa hosta do opisu; ta sama domena, brak albo błędny adres — ''.
 */
function foreignCanonical(item: SeoUrl): string {
  const canonical = item.google?.canonical;
  const key = canonical ? hostKey(canonical) : '';
  if (!canonical || !key || key === hostKey(item.url)) return '';
  try {
    return new URL(canonical).host.toLowerCase();
  } catch {
    return key;
  }
}

/** Opis w kolejce: strona uznana za kopię obcej domeny (pobrana przed zgłoszeniem) — co się stało i co zrobić; inaczej ''. */
function foreignNote(item: SeoUrl): string {
  const host = foreignCanonical(item);
  if (!host) return '';
  const crawl = item.google?.lastCrawl ? ` przy pobraniu ${plDay(item.google.lastCrawl)}` : '';
  return `Google${crawl} wskazał jako oryginał obcą stronę ${host} — to nie kwestia treści; zgłoś ją ponownie, żeby Google pobrał aktualną wersję.`;
}

/** Strona, której zgłoszenie nic nie da, dopóki jej nie poprawimy — opis albo null. */
function fixNeeded(item: SeoUrl): string | null {
  const google = item.google;
  if (!google || item.status === 'indexed') return null;
  if (google.robotsState === 'DISALLOWED') return 'Zablokowana w robots.txt — Google jej nie pobierze.';
  if (google.indexingState?.startsWith('BLOCKED')) return 'Strona blokuje indeksowanie (noindex) — usuń blokadę albo zdejmij ją z mapy strony.';
  // Obca domena jako oryginał — nie kopia naszej treści; zgłoszenie pomaga (`foreignNote`, błąd po zgłoszeniu — `pageError`).
  if (google.canonical && !foreignCanonical(item) && pathOf(google.canonical) !== pathOf(item.url)) {
    return `Google uznał ją za kopię strony ${pathOf(google.canonical)} — dopisz jej własną treść (np. szczegóły oferty, realizacje, FAQ), żeby się różniła.`;
  }
  return null;
}

/**
 * Błąd strony po zgłoszeniu: Google pobrał ją po zgłoszeniu i dostał błąd albo nie zindeksował jej mimo 3 zgłoszeń (od ostatniej
 * zmiany strony, ostatnie ponad 2 tygodnie temu) albo po zgłoszeniu nadal wskazuje obcą domenę jako oryginał — opis albo null.
 * Blokady i kopie innych stron tej domeny — `fixNeeded`.
 */
function pageError(item: SeoUrl, submissions: number, now: number): string | null {
  const fix = fixNeeded(item);
  if (fix) return fix;
  const google = item.google;
  if (!google || item.status !== 'requested' || !item.requestedAt) return null;
  const fetchError = google.fetchState ? FETCH_ERRORS[google.fetchState] : undefined;
  if (fetchError && time(google.lastCrawl) >= time(item.requestedAt)) {
    return `Google pobrał stronę po zgłoszeniu (${plDay(google.lastCrawl)}) i dostał: ${fetchError}. Sprawdź, czy strona działa, i zgłoś ją ponownie.`;
  }
  const foreign = foreignCanonical(item);
  if (foreign && time(google.lastCrawl) >= time(item.requestedAt)) {
    return `Google pobrał stronę po zgłoszeniu (${plDay(google.lastCrawl)}) i nadal wskazuje jako oryginał obcą stronę ${foreign}. `
      + 'Sprawdź w Search Console („Sprawdź adres URL” → „Przetestuj wersję opublikowaną”), co widzi Google — czy to ta sama strona co u odwiedzających.';
  }
  if (submissions >= MAX_REQUESTS && now - time(item.requestedAt) >= REQUEUE_MS && google.verdict && google.verdict !== 'PASS'
    && time(google.checkedAt) > time(item.requestedAt)) {
    return `Google nie zindeksował strony mimo ${submissions} zgłoszeń (ostatni stan: ${google.state || 'brak'}). Zwykle pomaga więcej własnej treści i linki z innych stron.`;
  }
  return null;
}

/** Stan do kolejki: nie w indeksie, nowa, zmieniona — albo zgłoszona ponad 2 tygodnie temu i wciąż poza indeksem (do 3 zgłoszeń). */
function priorityStatus(item: SeoUrl, now: number, submissions: number): PriorityStatus | null {
  if (ELIGIBLE.includes(item.status)) return item.status as PriorityStatus;
  const google = item.google;
  if (item.status === 'requested' && item.requestedAt && submissions < MAX_REQUESTS && now - time(item.requestedAt) >= REQUEUE_MS
    && google?.verdict && google.verdict !== 'PASS' && time(google.checkedAt) > time(item.requestedAt)) return 'requeue';
  return null;
}

/** Kolejka zgłoszeń (od najważniejszych) i błędy stron (z opisem, co się stało). */
function rank(urls: SeoUrl[], context: PriorityContext, log: EventLog, now = Date.now()) {
  const queue: Candidate[] = [];
  const errors: Candidate[] = [];
  for (const item of urls) {
    const submissions = submissionsOf(item, log);
    const error = pageError(item, submissions, now);
    if (error) {
      const priority = pagePriority(item.path, 'problem', context, item.google?.state);
      errors.push({ item, status: 'problem', score: priority.score, label: priority.label, reason: error });
      continue;
    }
    const status = priorityStatus(item, now, submissions);
    if (!status) continue;
    const priority = pagePriority(item.path, status, context, item.google?.state);
    const note = foreignNote(item);
    queue.push({ item, status, ...priority, reason: note ? `${priority.reason} · ${note}` : priority.reason });
  }
  const order = (a: Candidate, b: Candidate) => b.score - a.score || a.item.path.localeCompare(b.item.path);
  return { queue: queue.sort(order), errors: errors.sort(order) };
}

/** Podsumowanie domeny: w indeksie, czeka na Google (zgłoszone), w kolejce, błędy. */
function summaryOf(urls: SeoUrl[], queue: Candidate[], errors: Candidate[]): Summary {
  const busy = new Set([...queue, ...errors].map((candidate) => candidate.item.url));
  return {
    total: urls.length,
    indexed: urls.filter((item) => item.status === 'indexed').length,
    waiting: urls.filter((item) => item.status === 'requested' && !busy.has(item.url)).length,
    queue: queue.length,
    errors: errors.length,
  };
}

/** Faza: są strony do zgłoszenia — active; wszystko zgłoszone, Google jeszcze nie potwierdził — submitted; reszta — done. */
const phaseOf = (summary: Summary): SeoPhase => (summary.queue > 0 ? 'active' : summary.waiting > 0 ? 'submitted' : 'done');

function phaseMessage(phase: SeoPhase, summary: Summary): string {
  if (phase === 'active') return `Wznowiono — strony do zgłoszenia: ${summary.queue} (nowe, zmienione albo do ponownego zgłoszenia).`;
  if (phase === 'submitted') {
    return `Wszystkie strony zgłoszone. Czeka na Google: ${summary.waiting}, w indeksie: ${summary.indexed}, błędy: ${summary.errors}. Sprawdzam codziennie, aż Google je zindeksuje.`;
  }
  return `Indeksowanie zakończone. W indeksie: ${summary.indexed} z ${summary.total}, błędy: ${summary.errors}${summary.errors ? ' (szczegóły w „Błędy i problemy”)' : ''}. Harmonogram czuwa — wróci sam przy nowych lub zmienionych stronach.`;
}

/** Zapis w dzienniku; błąd zapisu nie zatrzymuje harmonogramu. */
async function logEvents(admin: SupabaseClient, rows: Row[]) {
  if (!rows.length) return;
  const { error } = await admin.from('seo_index_events').insert(rows.map((row) => ({ ...row, message: text(row.message).slice(0, 1000) })));
  if (error) console.error('[seo-index] dziennik', error);
}

const planItem = (candidate: Candidate): SeoPlanItem => ({
  url: candidate.item.url, path: candidate.item.path, label: candidate.label, reason: candidate.reason, score: candidate.score,
  status: candidate.item.status, done: false, indexed: false, requestedAt: candidate.item.requestedAt,
});

/** Kontekst kolejności: mavinci.pl — miasta, regiony i tytuły; strony marek — tryb ogólny. */
async function priorityContext(client: SupabaseClient, site: SeoSite, demand: Record<string, PageDemand>): Promise<PriorityContext> {
  if (!site.own) return { cityRegion: new Map(), demand, generic: true };
  const [cityRegion, titles] = await Promise.all([cityRegions(client), pageTitles(client)]);
  return { cityRegion, demand, titles };
}

/** Popyt z Search Console (28 dni kończące się 2 dni temu) według ścieżki strony tej domeny. */
async function pageDemand(access: GoogleAccess, site: SeoSite): Promise<Record<string, PageDemand>> {
  const end = new Date(Date.now() - 2 * 86_400_000);
  const start = new Date(end.getTime() - 27 * 86_400_000);
  const response = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(access.siteUrl)}/searchAnalytics/query`, {
    method: 'POST', headers: { Authorization: `Bearer ${access.accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10), dimensions: ['page'], rowLimit: 1000 }),
    cache: 'no-store', signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) return {};
  const payload = await response.json().catch(() => null) as Row | null;
  const demand: Record<string, PageDemand> = {};
  for (const row of ((payload?.rows || []) as Row[])) {
    const url = text(Array.isArray(row.keys) ? row.keys[0] : '');
    const path = hostKey(url) === site.key ? pathOf(url) : '';
    if (!path) continue;
    const impressions = Number(row.impressions) || 0;
    const current = demand[path] || { i: 0, c: 0, p: 0 };
    const total = current.i + impressions;
    demand[path] = {
      i: total, c: current.c + (Number(row.clicks) || 0),
      p: total ? Math.round(((current.p * current.i + (Number(row.position) || 0) * impressions) / total) * 10) / 10 : 0,
    };
  }
  // Zapis w liście dnia — najwyżej 800 stron z największą liczbą wyświetleń.
  return Object.fromEntries(Object.entries(demand).sort((a, b) => b[1].i - a[1].i).slice(0, DEMAND_LIMIT));
}

/** Lista dnia: sprawdzenie zgłoszonych i pierwszych pozycji kolejki w Google, potem `limit` najważniejszych stron. */
async function buildPlan(admin: SupabaseClient, site: SeoSite, sites: SeoSite[], day: string) {
  const [settings, urls, access, log] = await Promise.all([
    loadSettings(admin, site.key), loadIndexState(admin, site), googleAccessFor(site, sites).catch(() => null), loadEvents(admin, site.key),
  ]);
  // Bez adresów (nie udało się odczytać mapy strony) — błąd listy z opisem, a nie „wszystko zgłoszone”.
  if (!urls.length) throw new Error(`Nie udało się odczytać mapy strony ${site.key} — brak adresów do zgłoszenia. Sprawdź, czy /sitemap.xml działa.`);
  const linked: GoogleAccess | null = access && 'accessToken' in access ? access : null;
  const demand: Record<string, PageDemand> = linked ? await pageDemand(linked, site).catch(() => ({})) : {};
  const context = await priorityContext(admin, site, demand);
  const byUrl = new Map(urls.map((item) => [item.url, item]));
  const before = new Map(urls.map((item) => [item.url, item.status]));
  let checked = 0;
  const attempted = new Set<string>();
  // Błąd sprawdzenia jednej strony nie zatrzymuje listy — zapis w dzienniku i dalej.
  const inspectErrors = new Map<string, string>();

  const apply = async (results: Row[]) => {
    if (!results.length) return;
    const { error } = await admin.from('seo_index_requests').upsert(results, { onConflict: 'url' });
    if (error) throw new Error(`Nie udało się zapisać stanu z Google: ${error.message}`);
    for (const result of results) {
      const item = byUrl.get(text(result.url));
      if (!item) continue;
      item.google = googleOf(result);
      item.status = statusOf(item.lastmod, item.requestedAt, item.google);
    }
  };

  if (linked) {
    const now = Date.now();
    // 1. Zgłoszone (od doby do 60 dni temu), niesprawdzane od 2 dni — czy Google już je zindeksował.
    const recheck = urls
      .filter((item) => item.status === 'requested' && item.requestedAt
        && now - time(item.requestedAt) >= 86_400_000 && now - time(item.requestedAt) <= 60 * 86_400_000
        && now - time(item.google?.checkedAt) >= 2 * 86_400_000)
      .sort((a, b) => time(a.requestedAt) - time(b.requestedAt))
      .slice(0, RECHECK_LIMIT)
      .map((item) => item.url);
    if (recheck.length) {
      checked += recheck.length;
      const { results, problems } = await inspectUrls(linked, recheck);
      problems.forEach((problem) => inspectErrors.set(problem.url, problem.message));
      await apply(results);
    }
    // 2. Pierwsze pozycje kolejki bez świeżego sprawdzenia (7 dni) — w indeksie wypadają, wchodzą następne.
    let budget = INSPECT_LIMIT;
    while (budget > 0) {
      const pending = rank(urls, context, log).queue.slice(0, settings.dailyLimit)
        .filter((candidate) => Date.now() - time(candidate.item.google?.checkedAt) >= FRESH_MS && !attempted.has(candidate.item.url))
        .slice(0, budget)
        .map((candidate) => candidate.item.url);
      if (!pending.length) break;
      pending.forEach((url) => attempted.add(url));
      budget -= pending.length;
      checked += pending.length;
      const { results, problems } = await inspectUrls(linked, pending);
      problems.forEach((problem) => inspectErrors.set(problem.url, problem.message));
      await apply(results);
      // Google nie odpowiada — lista z tego, co już wiadomo.
      if (!results.length) break;
    }
  }

  const { queue, errors } = rank(urls, context, log);
  const queued = new Set(queue.map((candidate) => candidate.item.url));
  const summary = summaryOf(urls, queue, errors);
  const skipped = Array.from(attempted).filter((url) => !queued.has(url)).length;
  // Dzienny limit Google liczy też zgłoszenia zrobione dziś przed przygotowaniem listy.
  const requestedToday = urls.filter((item) => item.requestedAt && warsawDay(item.requestedAt) === day).length;
  const items: StoredItem[] = queue
    .filter((candidate) => !(candidate.item.requestedAt && warsawDay(candidate.item.requestedAt) === day))
    .slice(0, Math.max(0, settings.dailyLimit - requestedToday))
    .map((candidate) => ({
      url: candidate.item.url, path: candidate.item.path, label: candidate.label.slice(0, 200), reason: candidate.reason.slice(0, 400),
      score: candidate.score, status: candidate.item.status,
    }));

  // Dziennik: strony, które weszły do indeksu, nowe błędy stron (z opisem), błędy, które ustąpiły, błędy sprawdzania w Google.
  const now = new Date().toISOString();
  const errorUrls = new Set(errors.map((candidate) => candidate.item.url));
  const newErrors = errors.filter((candidate) => !log.openErrors.has(candidate.item.url));
  const fixed = Array.from(log.openErrors.entries()).filter(([url]) => !errorUrls.has(url));
  const events: Row[] = [
    ...urls.filter((item) => item.status === 'indexed' && before.get(item.url) !== 'indexed' && item.requestedAt).map((item) => ({
      site: site.key, url: item.url, kind: 'indexed', message: `Strona jest w indeksie Google (zgłoszona ${plDay(item.requestedAt)}).`,
    })),
    ...newErrors.map((candidate) => ({
      site: site.key, url: candidate.item.url, kind: 'page_error', message: candidate.reason,
      details: { status: candidate.item.status, google: candidate.item.google?.state || null, fetch: candidate.item.google?.fetchState || null },
    })),
    ...fixed.map(([url]) => {
      const item = byUrl.get(url);
      const state = !item ? 'strony nie ma już w mapie strony' : item.status === 'indexed' ? 'strona jest w indeksie' : 'strona wróciła do kolejki zgłoszeń';
      return { site: site.key, url, kind: 'page_fixed', message: `Problem ustąpił — ${state}.` };
    }),
    ...Array.from(inspectErrors.entries()).map(([url, message]) => ({
      site: site.key, url, kind: 'inspect_error', message: `Sprawdzenie w Google nie powiodło się: ${message} Strona zostanie sprawdzona przy kolejnej liście.`,
    })),
  ];
  await logEvents(admin, events);
  const fixedIds = fixed.map(([, row]) => text(row.id)).filter(isUuid);
  if (fixedIds.length) {
    const { error } = await admin.from('seo_index_events').update({ resolved_at: now }).in('id', fixedIds);
    if (error) console.error('[seo-index] dziennik — ustąpione błędy', error);
  }

  return {
    items, demand, checked: Math.min(2000, checked), skipped: Math.min(2000, skipped), summary, phase: phaseOf(summary), previousPhase: settings.phase,
    newErrors: newErrors.map((candidate) => ({ label: candidate.label, reason: candidate.reason })),
  };
}

/** Powiadomienie harmonogramu do osób z „Powiadamiaj mnie” (okno powiadomień 8:00–15:00; poza nim — kolejka do 8:00). */
async function notifySite(admin: SupabaseClient, site: SeoSite, payload: { key: string; kind: string; title: string; message: string; type: 'info' | 'success' | 'warning'; metadata: Row }) {
  const settings = await loadSettings(admin, site.key);
  if (!settings.notifyEmployeeIds.length) return false;
  const { data, error } = await admin.from('employees').select('id, auth_user_id, is_active').in('id', settings.notifyEmployeeIds);
  if (error) throw new Error(error.message);
  const users = ((data || []) as Row[]).filter((row) => row.is_active !== false)
    .map((row) => text(row.auth_user_id) || text(row.id)).filter(isUuid);
  if (!users.length) return false;
  const { error: notifyError } = await admin.rpc('enqueue_crm_business_notification', {
    p_deduplication_key: payload.key,
    p_notification_kind: payload.kind,
    p_title: `Google${site.own ? '' : ` (${site.key})`}: ${payload.title}`,
    p_message: payload.message,
    p_type: payload.type,
    p_category: 'system',
    p_action_url: `/crm/page/seo?site=${encodeURIComponent(site.key)}`,
    p_related_entity_type: null,
    p_related_entity_id: null,
    p_metadata: { seo_site: site.key, ...payload.metadata },
    p_recipient_user_ids: users,
  });
  if (notifyError) throw new Error(notifyError.message);
  return true;
}

/** Powiadomienie o liście dnia (z liczbą nowych błędów stron). */
async function notifyPlan(admin: SupabaseClient, site: SeoSite, day: string, items: StoredItem[], newErrors: number) {
  const more = items.length - 3;
  const names = items.slice(0, 3).map((item) => item.label).join(', ');
  const sent = await notifySite(admin, site, {
    key: `seo-index-daily:${site.key}:${day}`, kind: 'seo_index_daily', type: 'info',
    title: `${items.length} ${plural(items.length, 'strona', 'strony', 'stron')} do zgłoszenia dziś`,
    message: `${names}${more > 0 ? ` i ${more} ${plural(more, 'kolejna', 'kolejne', 'kolejnych')}` : ''}. `
      + 'Przy każdej „Zgłoś w Google”, a w Search Console „Poproś o zindeksowanie”.'
      + (newErrors ? ` Nowe błędy stron: ${newErrors} — szczegóły w „Błędy i problemy”.` : ''),
    metadata: { seo_index_day: day, count: items.length, errors: newErrors },
  });
  if (sent) await admin.from('seo_index_batches').update({ notified_at: new Date().toISOString() }).eq('site', site.key).eq('day', day);
}

/** Zajęcie dnia: nowa lista albo ponowienie nieudanej (przerwanej). false — lista jest gotowa albo w przygotowaniu. */
async function claimDay(admin: SupabaseClient, site: string, day: string, source: 'schedule' | 'manual', createdBy: string | null): Promise<boolean> {
  const inserted = await admin.from('seo_index_batches').insert({ site, day, status: 'preparing', source, created_by: createdBy }).select('day');
  if (!inserted.error) return true;
  if (inserted.error.code !== '23505') throw new Error(inserted.error.message);
  const { data, error } = await admin.from('seo_index_batches').select('status, attempts, started_at').eq('site', site).eq('day', day).maybeSingle();
  if (error) throw new Error(error.message);
  const row = data as Row | null;
  if (!row) return false;
  const stale = row.status === 'preparing' && Date.now() - time(text(row.started_at)) > PREPARING_MS;
  if (row.status === 'ready' || (row.status === 'preparing' && !stale)) return false;
  const attempts = Number(row.attempts) || 1;
  if (source === 'schedule' && attempts >= 3) return false;
  const { data: updated, error: updateError } = await admin.from('seo_index_batches').update({
    status: 'preparing', attempts: Math.min(10, attempts + 1), started_at: new Date().toISOString(), finished_at: null, error: null,
    source, created_by: createdBy, items: [], checked: 0, skipped: 0,
  }).eq('site', site).eq('day', day).eq('status', text(row.status)).eq('attempts', attempts).select('day');
  if (updateError) throw new Error(updateError.message);
  return Boolean(updated?.length);
}

async function saveBatch(admin: SupabaseClient, site: string, day: string, values: Row) {
  try {
    const { error } = await admin.from('seo_index_batches').update(values).eq('site', site).eq('day', day);
    if (error) throw new Error(error.message);
  } catch (cause) {
    console.error('[seo-index] zapis listy dnia', cause);
    throw cause;
  }
}

/**
 * Przygotowanie listy (nie rzuca — błąd zapisuje w liście dnia i w dzienniku). Po liście: faza harmonogramu (zmiana — wpis w dzienniku
 * i powiadomienie o zakończeniu albo wszystkich zgłoszonych stronach), powiadomienie o liście albo o nowych błędach stron.
 */
async function completePlan(admin: SupabaseClient, site: SeoSite, sites: SeoSite[], day: string, notify: boolean) {
  try {
    const plan = await buildPlan(admin, site, sites, day);
    await saveBatch(admin, site.key, day, {
      status: 'ready', items: plan.items, demand: plan.demand, checked: plan.checked, skipped: plan.skipped,
      finished_at: new Date().toISOString(), error: null,
    });
    const phaseChanged = plan.phase !== plan.previousPhase;
    if (phaseChanged) {
      const { error } = await admin.from('seo_index_settings')
        .upsert({ site: site.key, phase: plan.phase, phase_at: new Date().toISOString() }, { onConflict: 'site' });
      if (error) console.error('[seo-index] faza', error);
      await logEvents(admin, [{ site: site.key, kind: 'phase', message: phaseMessage(plan.phase, plan.summary), details: { phase: plan.phase, ...plan.summary } }]);
    }
    if (!notify) return;
    const send = async () => {
      if (plan.items.length) {
        await notifyPlan(admin, site, day, plan.items, plan.newErrors.length);
        return;
      }
      if (phaseChanged && plan.phase !== 'active') {
        await notifySite(admin, site, {
          key: `seo-index-phase:${site.key}:${day}:${plan.phase}`, kind: 'seo_index_phase', type: plan.summary.errors ? 'warning' : 'success',
          title: plan.phase === 'done' ? 'indeksowanie zakończone' : 'wszystkie strony zgłoszone',
          message: phaseMessage(plan.phase, plan.summary), metadata: { seo_index_day: day, phase: plan.phase, ...plan.summary },
        });
        return;
      }
      if (plan.newErrors.length) {
        const details = plan.newErrors.slice(0, 2).map((entry) => `${entry.label} — ${entry.reason}`).join(' ');
        await notifySite(admin, site, {
          key: `seo-index-errors:${site.key}:${day}`, kind: 'seo_index_errors', type: 'warning',
          title: `${plan.newErrors.length} ${plural(plan.newErrors.length, 'strona', 'strony', 'stron')} z błędem`,
          message: `${details.slice(0, 400)}${plan.newErrors.length > 2 ? ` I ${plan.newErrors.length - 2} więcej.` : ''} Szczegóły w „Błędy i problemy”.`,
          metadata: { seo_index_day: day, errors: plan.newErrors.length },
        });
      }
    };
    await send().catch((cause) => console.error('[seo-index] powiadomienie', cause));
  } catch (cause) {
    console.error('[seo-index] lista dnia', cause);
    const message = cause instanceof Error && cause.message ? cause.message : 'Nie udało się przygotować listy.';
    await saveBatch(admin, site.key, day, { status: 'failed', finished_at: new Date().toISOString(), error: message.slice(0, 2000) }).catch(() => undefined);
    try {
      await logEvents(admin, [{ site: site.key, kind: 'batch_failed', message: `Nie udało się przygotować listy na ${plDay(`${day}T12:00:00Z`)}: ${message}` }]);
      // Harmonogram: po 3. nieudanej próbie danego dnia — powiadomienie (wcześniejsze próby powtarza co godzinę).
      const { data } = await admin.from('seo_index_batches').select('attempts, source').eq('site', site.key).eq('day', day).maybeSingle();
      const row = (data as Row | null) || {};
      if (notify && row.source === 'schedule' && Number(row.attempts) >= 3) {
        await notifySite(admin, site, {
          key: `seo-index-failed:${site.key}:${day}`, kind: 'seo_index_failed', type: 'warning',
          title: 'nie udało się przygotować listy',
          message: `${message.slice(0, 300)} Harmonogram próbował 3 razy — sprawdź połączenie z Google w ustawieniach marketingu albo przygotuj listę ręcznie.`,
          metadata: { seo_index_day: day },
        });
      }
    } catch (inner) {
      console.error('[seo-index] zapis błędu listy', inner);
    }
  }
}

/** Lista na dziś dla domeny: harmonogram (czeka na wynik, z powiadomieniem) albo ręcznie z CRM, Maca, telefonu (w tle). */
export async function startIndexPlan(options: {
  site: string | null; source: 'schedule' | 'manual'; createdBy: string | null; notify: boolean; background: boolean;
}) {
  const admin = createSupabaseAdminClient();
  const { site, sites } = await seoSite(admin, options.site);
  const day = warsawDay();
  if (!(await claimDay(admin, site.key, day, options.source, options.createdBy))) return { site: site.key, day, started: false };
  const work = completePlan(admin, site, sites, day, options.notify);
  if (options.background) void work;
  else await work;
  return { site: site.key, day, started: true };
}

/** Wywołanie z harmonogramu bazy (`/bridge/website/seo-worker`, `site` — domena; bez niej — mavinci.pl). */
export async function runScheduledIndexPlan(siteKey: string | null) {
  const admin = createSupabaseAdminClient();
  const sites = await seoSites(admin);
  const wanted = hostKey(text(siteKey));
  const site = wanted ? sites.find((item) => item.key === wanted) : sites[0];
  if (!site) return { site: wanted || null, day: warsawDay(), started: false, skipped: 'unknown-site' };
  const settings = await loadSettings(admin, site.key);
  if (!settings.enabled) return { site: site.key, day: warsawDay(), started: false, skipped: 'disabled' };
  return startIndexPlan({ site: site.key, source: 'schedule', createdBy: null, notify: true, background: false });
}

/** Stan listy dnia; „w przygotowaniu” dłużej niż 15 minut (np. restart serwera) — nieudana. */
function batchStatus(row: Row | null): { status: 'none' | 'preparing' | 'ready' | 'failed'; error: string | null } {
  if (!row) return { status: 'none', error: null };
  if (row.status === 'preparing' && Date.now() - time(text(row.started_at)) > PREPARING_MS) {
    return { status: 'failed', error: 'Przygotowanie listy zostało przerwane — spróbuj ponownie.' };
  }
  const status = row.status === 'ready' || row.status === 'failed' ? row.status : 'preparing';
  return { status, error: text(row.error) || null };
}

/** Harmonogram domeny dla CRM, Maca i telefonu: ustawienia, lista na dziś, plan kolejnych dni, strony do poprawy. */
async function scheduleState(ctx: NativeContext, site: SeoSite, urls: SeoUrl[], googleConnected: boolean) {
  const day = warsawDay();
  const [settings, todayRes, demandRes, log] = await Promise.all([
    loadSettings(ctx.supabase, site.key),
    ctx.supabase.from('seo_index_batches').select('day, status, items, checked, skipped, source, created_by, started_at, finished_at, error')
      .eq('site', site.key).eq('day', day).maybeSingle(),
    ctx.supabase.from('seo_index_batches').select('demand').eq('site', site.key).eq('status', 'ready')
      .order('day', { ascending: false }).limit(1).maybeSingle(),
    loadEvents(ctx.supabase, site.key),
  ]);
  check(todayRes.error, 'Nie udało się pobrać listy na dziś.');
  check(demandRes.error, 'Nie udało się pobrać danych Search Console.');
  const todayRow = (todayRes.data as Row | null) || null;
  const names = await employeeNames(ctx.supabase, [...settings.notifyEmployeeIds, todayRow?.created_by, ...log.recent.map((row) => row.created_by)]);
  const demand = ((demandRes.data as Row | null)?.demand || {}) as Record<string, PageDemand>;
  const context = await priorityContext(ctx.supabase, site, demand);
  const byUrl = new Map(urls.map((item) => [item.url, item]));
  const requestedToday = (item: SeoUrl | undefined) => Boolean(item?.requestedAt && warsawDay(item.requestedAt) === day);

  const { status, error } = batchStatus(todayRow);
  const stored = (Array.isArray(todayRow?.items) ? todayRow?.items : []) as Row[];
  const items: SeoPlanItem[] = stored.map((entry) => {
    const item = byUrl.get(text(entry.url));
    return {
      url: text(entry.url), path: text(entry.path), label: text(entry.label), reason: text(entry.reason), score: Math.round(Number(entry.score) || 0),
      status: item?.status || text(entry.status), done: requestedToday(item), indexed: item?.status === 'indexed', requestedAt: item?.requestedAt || null,
    };
  });

  const { queue, errors } = rank(urls, context, log);
  const taken = new Set(items.map((item) => item.url));
  const rest = queue.filter((candidate) => !taken.has(candidate.item.url) && !requestedToday(candidate.item));
  // Bez listy na dziś (przed godziną harmonogramu albo po błędzie) plan zaczyna się od dziś — to podgląd listy.
  const offset = status === 'none' || status === 'failed' ? 0 : 1;
  const limit = settings.dailyLimit;
  const upcoming: Array<{ day: string; items: SeoPlanItem[] }> = [];
  for (let index = 0; index < PLAN_DAYS && index * limit < rest.length; index += 1) {
    upcoming.push({ day: addDays(day, index + offset), items: rest.slice(index * limit, (index + 1) * limit).map(planItem) });
  }
  const createdBy = text(todayRow?.created_by).toLowerCase();
  return {
    enabled: settings.enabled,
    dailyLimit: limit,
    sendHour: settings.sendHour,
    recipients: settings.notifyEmployeeIds.map((id) => ({ id, name: names.get(id) || 'Pracownik' })),
    notifyMe: settings.notifyEmployeeIds.includes(ctx.employee.id.toLowerCase()),
    canEdit: websiteAccess(ctx).canEdit,
    googleConnected,
    today: {
      day, status, error, items,
      source: todayRow ? text(todayRow.source) || 'schedule' : null,
      createdByName: createdBy ? names.get(createdBy) || null : null,
      finishedAt: todayRow?.finished_at ? new Date(text(todayRow.finished_at)).toISOString() : null,
      checked: Number(todayRow?.checked) || 0,
      skipped: Number(todayRow?.skipped) || 0,
    },
    upcoming,
    remaining: rest.length,
    daysNeeded: Math.ceil(rest.length / limit),
    // Błędy i problemy (dawniej „Wymagają poprawki”): co się stało i od kiedy.
    needsFix: errors.slice(0, 50).map((candidate) => ({
      ...planItem(candidate),
      since: isoOrNull(text(log.openErrors.get(candidate.item.url)?.created_at) || candidate.item.google?.checkedAt),
    })),
    phase: settings.phase,
    phaseAt: isoOrNull(settings.phaseAt),
    summary: summaryOf(urls, queue, errors),
    events: log.recent.map((row) => ({
      id: text(row.id), at: isoOrNull(text(row.created_at)) || '', kind: text(row.kind), url: text(row.url) || null,
      path: text(row.url) ? pathOf(text(row.url)) : null, message: text(row.message),
      byName: row.created_by ? names.get(text(row.created_by).toLowerCase()) || null : null,
    })),
  };
}

export type SeoSchedule = Awaited<ReturnType<typeof scheduleState>>;

/**
 * Stan SEO z harmonogramem (GET op=seo i odpowiedzi operacji SEO). Harmonogram niedostępny (np. migracja jeszcze nie
 * uruchomiona) nie blokuje reszty panelu — `schedule: null` i opis problemu.
 */
export async function seoWithSchedule<T extends { site: string; urls: SeoUrl[]; google: { connected: boolean }; dailyLimit: number }>(ctx: NativeContext, base: Promise<T>) {
  const state = await base;
  try {
    const { site } = await seoSite(ctx.supabase, state.site);
    const schedule = await scheduleState(ctx, site, state.urls, state.google.connected);
    return { ...state, dailyLimit: schedule.dailyLimit, schedule, scheduleProblem: null as string | null };
  } catch (cause) {
    return { ...state, schedule: null as SeoSchedule | null, scheduleProblem: cause instanceof Error && cause.message ? cause.message : 'Harmonogram zgłoszeń jest niedostępny.' };
  }
}

/** POST op=seoSchedule {site, enabled?, dailyLimit?, sendHour?, notifyMe?} — ustawienia harmonogramu domeny (edycja strony). */
export async function seoScheduleSave(ctx: NativeContext, body: Row) {
  if (!websiteAccess(ctx).canEdit) fail('Harmonogram zgłoszeń zmienia osoba z uprawnieniem do edycji strony WWW.', 403);
  const { site } = await seoSite(ctx.supabase, text(body.site));
  const current = await loadSettings(ctx.supabase, site.key);
  const patch: Row = {};
  if (typeof body.enabled === 'boolean') patch.enabled = body.enabled;
  if (body.dailyLimit !== undefined) {
    const value = Number(body.dailyLimit);
    if (!Number.isInteger(value) || value < 1 || value > 12) fail('Liczba stron dziennie: od 1 do 12.');
    patch.daily_limit = value;
  }
  if (body.sendHour !== undefined) {
    const value = Number(body.sendHour);
    if (!Number.isInteger(value) || value < 8 || value > 14) fail('Godzina listy: od 8:00 do 14:00 (powiadomienia dochodzą między 8:00 a 15:00).');
    patch.send_hour = value;
  }
  if (typeof body.notifyMe === 'boolean') {
    const me = ctx.employee.id.toLowerCase();
    const others = current.notifyEmployeeIds.filter((id) => id !== me);
    const next = body.notifyMe ? [...others, me] : others;
    if (next.length > 20) fail('Powiadomienia o liście może dostawać najwyżej 20 osób.');
    patch.notify_employee_ids = next;
  }
  if (!Object.keys(patch).length) fail('Brak zmian w harmonogramie.');
  // Pierwsza zmiana harmonogramu domeny dodaje jej wiersz (upsert — wstawienie albo zmiana podanych pól).
  const { data, error } = await ctx.supabase.from('seo_index_settings').upsert({ site: site.key, ...patch }, { onConflict: 'site' }).select('enabled');
  check(error, 'Nie udało się zapisać harmonogramu.');
  if (!data?.length) fail('Brak uprawnień do zmiany harmonogramu zgłoszeń.', 403);
  // Włączenie harmonogramu — lista na dziś od razu (bez czekania do jutra), jeśli jej jeszcze nie ma.
  if (patch.enabled === true && !current.enabled) {
    await startIndexPlan({ site: site.key, source: 'manual', createdBy: ctx.employee.id, notify: false, background: true });
  }
  return site.key;
}

/** POST op=seoPlanPrepare {site} — lista na dziś teraz (w tle; klient odpytuje op=seoPlanStatus). */
export async function seoPlanPrepare(ctx: NativeContext, body: Row) {
  if (!websiteAccess(ctx).canEdit) fail('Listę zgłoszeń przygotowuje osoba z uprawnieniem do edycji strony WWW.', 403);
  return (await startIndexPlan({ site: text(body.site) || null, source: 'manual', createdBy: ctx.employee.id, notify: false, background: true })).site;
}

/** GET op=seoPlanStatus[&site] — stan listy na dziś (lekkie odpytywanie w czasie przygotowania). */
export async function seoPlanStatus(ctx: NativeContext, siteKey?: string | null) {
  const { site } = await seoSite(ctx.supabase, siteKey);
  const day = warsawDay();
  const { data, error } = await ctx.supabase.from('seo_index_batches').select('status, started_at, error').eq('site', site.key).eq('day', day).maybeSingle();
  check(error, 'Nie udało się pobrać stanu listy na dziś.');
  return { site: site.key, day, ...batchStatus((data as Row | null) || null) };
}
