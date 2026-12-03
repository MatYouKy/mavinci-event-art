import 'server-only';
import type { NativeContext } from './auth';
import { websiteAccess } from './website';
import { createSupabaseAdminClient } from '@/lib/supabase/admin.server';
import { check, employeeNames, fail, text, type Row } from '@/lib/social/socialCommon.server';
import { googleAccessFor, hostKey, pathOf, seoSite, siteUrls, type SeoSite } from './websiteSeo.server';

/*
 * Strona → „SEO i indeksowanie” → „Analiza AI” (u348). Dane:
 *  - Google Search Console (ostatnie 28 dni wobec poprzednich 28): wyszukiwania, strony, pozycje, CTR — przez połączenie
 *    Google marketingu (`googleSearchConsoleAccess`),
 *  - treść naszych stron (tytuł, opis, H1/H2, liczba słów) — najważniejsze i najsłabsze adresy z mapy strony,
 *  - stan indeksu adresów (ostatnie sprawdzenia „Sprawdź w Google”),
 *  - konkurencja: wyszukiwanie w sieci (OpenAI web search) dla kilku fraz, na których jesteśmy blisko 1. strony — to obraz
 *    tego, kto jest widoczny i co ma na stronie, a nie dokładne pozycje Google.
 * Wynik: priorytety, strony z za małą treścią, poprawki tytułów i opisów, pomysły na treści, wnioski z konkurencji —
 * zapis w `seo_ai_reports`. Dane zagregowane (bez danych osobowych).
 * Każda strona marki osobno (u350, `site`): mavinci.pl oraz strony marek z „Moje firmy” (eventrulers.pl, nastrojowo-event.pl…) —
 * opis marki i frazy konkurencji w `SITE_PROFILES`; rekomendacje dla stron spoza CRM dotyczą ich treści i metadanych.
 */

type Gsc = { keys: string[]; clicks: number; impressions: number; ctr: number; position: number };
type PageFacts = { url: string; title: string; description: string; h1: string; h2: string[]; words: number; status: number };

const MODEL = () => process.env.OPENAI_MARKETING_MODEL || 'gpt-5.4';
const day = (date: Date) => date.toISOString().slice(0, 10);
const shift = (date: Date, days: number) => new Date(date.getTime() + days * 86_400_000);
const round = (value: number, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;

async function searchAnalytics(token: string, siteUrl: string, body: Row): Promise<Gsc[]> {
  const response = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout(30_000),
  });
  const payload = await response.json().catch(() => null) as Row | null;
  if (!response.ok) fail(`Search Console: ${text(payload?.error?.message) || `błąd ${response.status}`}.`, 502);
  return ((payload?.rows || []) as Row[]).map((row) => ({
    keys: (row.keys || []).map(String), clicks: Number(row.clicks || 0), impressions: Number(row.impressions || 0),
    ctr: Number(row.ctr || 0), position: Number(row.position || 0),
  }));
}

const decode = (value: string) => value.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();

/** Treść strony: tytuł, opis, nagłówki, liczba słów w <main> (albo <body>) bez skryptów i stylów. */
async function pageFacts(url: string): Promise<PageFacts> {
  try {
    const response = await fetch(url, { cache: 'no-store', redirect: 'follow', signal: AbortSignal.timeout(12_000), headers: { 'User-Agent': 'MAVINCI-CRM-SEO/1.0' } });
    const html = (await response.text()).slice(0, 1_500_000);
    const pick = (pattern: RegExp) => decode((pattern.exec(html)?.[1] || '').replace(/<[^>]+>/g, ' '));
    const main = /<main[\s\S]*?<\/main>/i.exec(html)?.[0] || /<body[\s\S]*?<\/body>/i.exec(html)?.[0] || html;
    const textOnly = decode(main.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>|<svg[\s\S]*?<\/svg>/gi, ' ').replace(/<[^>]+>/g, ' '));
    return {
      url, status: response.status,
      title: pick(/<title[^>]*>([\s\S]*?)<\/title>/i),
      description: decode(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i.exec(html)?.[1] || ''),
      h1: pick(/<h1[^>]*>([\s\S]*?)<\/h1>/i),
      h2: Array.from(main.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)).map((match) => decode(match[1].replace(/<[^>]+>/g, ' '))).filter(Boolean).slice(0, 12),
      words: textOnly.split(' ').filter((word) => /\p{L}{2,}/u.test(word)).length,
    };
  } catch {
    return { url, status: 0, title: '', description: '', h1: '', h2: [], words: 0 };
  }
}

async function inBatches<T, R>(items: T[], size: number, work: (item: T) => Promise<R>) {
  const out: R[] = [];
  for (let index = 0; index < items.length; index += size) out.push(...await Promise.all(items.slice(index, index + size).map(work)));
  return out;
}

function responseText(payload: Row | null) {
  if (typeof payload?.output_text === 'string') return payload.output_text as string;
  for (const item of (payload?.output || []) as Row[]) {
    if (item?.type !== 'message') continue;
    for (const content of (item.content || []) as Row[]) if (content?.type === 'output_text' && typeof content.text === 'string') return content.text as string;
  }
  return '';
}

async function openai(body: Row, timeoutMs: number): Promise<string> {
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST', headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL(), store: false, ...body }), signal: AbortSignal.timeout(timeoutMs),
  });
  const payload = await response.json().catch(() => null) as Row | null;
  if (!response.ok) throw new Error(text(payload?.error?.message) || `OpenAI: błąd ${response.status}`);
  return responseText(payload);
}

const SITE_FACTS = [
  'MAVINCI Event & ART — agencja eventowa z Olsztyna (biuro i magazyn ul. Towarowa 20B). Organizuje eventy firmowe, integracje, gale,',
  'wieczory tematyczne, kasyno eventowe i zapewnia technikę: nagłośnienie Meyer Sound LINA, ekrany LED, oświetlenie, multimedia, streaming.',
  'Cel: najmocniej lokalnie (Olsztyn, Warmia i Mazury), z dojazdem także Pomorze (Trójmiasto), Mazowsze (Warszawa) i Kujawy (Bydgoszcz, Toruń)',
  'oraz cała Polska. Firma celowo nie ma wizytówki Google (Google Business Profile) — nie proponuj jej. Strony miast poza regionami',
  'docelowymi są celowo wyłączone z indeksu (unikamy stron-kopii). Nie proponuj wymyślonych realizacji, opinii, certyfikatów ani cen,',
  'ani marek sprzętu innych niż Meyer Sound. Strona ma moduły: Poradniki (/poradniki), Realizacje (portfolio), strony województw',
  '(/obszar-dzialania/…), strony ofert w miastach (/oferta/konferencje|technika-sceniczna|wieczory-tematyczne|kasyno/<miasto>).',
].join(' ');

const RULES = 'Nie proponuj wymyślonych realizacji, opinii, certyfikatów, cen ani sprzętu, którego marka nie ma.';

/** Opis marki, frazy do badania konkurencji i fraz z nazwą marki (pomijane w szansach) — dla stron marek. */
type SiteProfile = { facts: string; queries: string[]; brand: RegExp };
const SITE_PROFILES: Record<string, SiteProfile> = {
  'mavinci.pl': {
    facts: SITE_FACTS,
    queries: ['agencja eventowa Olsztyn', 'obsługa techniczna konferencji Olsztyn', 'nagłośnienie konferencji Warszawa'],
    brand: /mavinci|mavinc|mawinci/i,
  },
  'eventrulers.pl': {
    facts: [
      'Event Rulers — marka MAVINCI z Olsztyna (Warmia i Mazury): DJ, wodzirej i muzyka na żywo na wesela, studniówki i imprezy',
      'okolicznościowe; atrakcje (m.in. ścianki dekoracyjne, napisy LOVE i MIŁOŚĆ, dekoracja światłem, fotolustro, ekran LED, fontanny iskier,',
      'taniec w chmurach); własne nagłośnienie i oświetlenie. Sekcje strony: /uslugi, /atrakcje, /portfolio.',
    ].join(' '),
    queries: ['DJ na wesele Olsztyn', 'DJ na studniówkę Olsztyn', 'atrakcje na wesele Olsztyn'],
    brand: /event\s*rulers/i,
  },
  'nastrojowo-event.pl': {
    facts: [
      'NASTROJOWO — firma eventowa z Bartoszyc (Warmia i Mazury): organizacja wesel, eventów i uroczystości, wypożyczalnia dekoracji',
      '(ścianki, cekiny, napisy, lampy, dywany, balonowe tło), atrakcje, warsztaty i szkolenia. Sekcje strony: /wesela, /eventy, /wypozyczalnia,',
      '/balonowe-tlo, /atrakcje.',
    ].join(' '),
    queries: ['dekoracje na wesele Bartoszyce', 'wypożyczalnia dekoracji Warmia i Mazury', 'organizacja wesel Warmia i Mazury'],
    brand: /nastrojowo/i,
  },
};

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Profil strony; marka spoza listy — opis tylko z treści stron, fraza marki z nazwy i domeny. */
function siteProfile(site: SeoSite): SiteProfile {
  const known = SITE_PROFILES[site.key];
  if (known) return known;
  const words = [site.name, site.key.split('.')[0]].map((value) => value.trim()).filter((value) => value.length >= 3);
  return {
    facts: `${site.name} (${site.key}) — opisuj markę wyłącznie na podstawie treści jej stron z danych.`,
    queries: [],
    brand: new RegExp(words.length ? words.map((value) => escapeRegExp(value).replace(/\s+/g, '\\s*')).join('|') : '(?!)', 'i'),
  };
}

const REPORT_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['summary', 'priorities', 'thinContent', 'titleFixes', 'contentIdeas', 'competitors'],
  properties: {
    summary: { type: 'string', description: '3–5 zdań: jak strona radzi sobie w Google i co jest najważniejsze.' },
    priorities: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['title', 'why', 'action', 'pages', 'impact'], properties: {
      title: { type: 'string' }, why: { type: 'string', description: 'Uzasadnienie z liczbami z danych.' }, action: { type: 'string', description: 'Konkretne kroki w CRM / na stronie.' },
      pages: { type: 'array', items: { type: 'string' } }, impact: { type: 'string', enum: ['wysoki', 'średni', 'niski'] } } } },
    thinContent: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['page', 'problem', 'add'], properties: {
      page: { type: 'string' }, problem: { type: 'string' }, add: { type: 'string', description: 'Jakie sekcje / tematy dopisać (bez wymyślonych faktów).' } } } },
    titleFixes: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['page', 'title', 'description', 'reason'], properties: {
      page: { type: 'string' }, title: { type: 'string', description: 'Nowy tytuł do 60 znaków.' }, description: { type: 'string', description: 'Nowy opis 120–155 znaków.' }, reason: { type: 'string' } } } },
    contentIdeas: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['topic', 'type', 'queries', 'why'], properties: {
      topic: { type: 'string' }, type: { type: 'string', enum: ['poradnik', 'strona miasta', 'realizacja', 'sekcja na stronie'] },
      queries: { type: 'array', items: { type: 'string' } }, why: { type: 'string' } } } },
    competitors: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['query', 'competitor', 'url', 'strengths', 'action'], properties: {
      query: { type: 'string' }, competitor: { type: 'string' }, url: { type: 'string' }, strengths: { type: 'string', description: 'Co ma ich strona, czego brakuje naszej.' },
      action: { type: 'string', description: 'Co zrobić u nas (bez kopiowania treści).' } } } },
  },
};

export type SeoAiReport = {
  summary: string;
  priorities: Array<{ title: string; why: string; action: string; pages: string[]; impact: string }>;
  thinContent: Array<{ page: string; problem: string; add: string }>;
  titleFixes: Array<{ page: string; title: string; description: string; reason: string }>;
  contentIdeas: Array<{ topic: string; type: string; queries: string[]; why: string }>;
  competitors: Array<{ query: string; competitor: string; url: string; strengths: string; action: string }>;
};

const RUN_LIMIT_MS = 10 * 60_000;

/** Stan analizy; „w toku” dłużej niż 10 minut (np. restart serwera) — nieudana. */
function statusOf(row: Row) {
  const status = text(row.status) || 'ready';
  if (status === 'running' && Date.now() - (Date.parse(text(row.created_at)) || 0) > RUN_LIMIT_MS) {
    return { status: 'failed', error: 'Analiza nie zakończyła się (przerwana po stronie serwera) — uruchom ponownie.' };
  }
  return { status, error: text(row.error) || null };
}

function reportDTO(row: Row, names: Map<string, string>) {
  return {
    ...statusOf(row),
    id: String(row.id), createdAt: text(row.created_at), createdByName: row.created_by ? names.get(String(row.created_by).toLowerCase()) || null : null,
    periodStart: text(row.period_start), periodEnd: text(row.period_end), model: text(row.model),
    data: (row.data || {}) as Row, report: (row.report || {}) as SeoAiReport,
  };
}

/** GET op=seoAi[&site][&id] — ostatni (albo wskazany) raport strony, lista wcześniejszych i czy można uruchomić analizę. */
export async function seoAiReports(ctx: NativeContext, id?: string | null, siteKey?: string | null) {
  const { site } = await seoSite(ctx.supabase, siteKey);
  const { data, error } = await ctx.supabase.from('seo_ai_reports').select('id, created_at, created_by, period_start, period_end, model, status, error')
    .eq('site', site.key).order('created_at', { ascending: false }).limit(20);
  check(error, 'Nie udało się pobrać analiz AI.');
  const list = (data || []) as Row[];
  const wanted = id && list.some((row) => String(row.id) === id) ? id : list[0]?.id;
  let current: Row | null = null;
  if (wanted) {
    const result = await ctx.supabase.from('seo_ai_reports').select('*').eq('id', wanted).maybeSingle();
    check(result.error, 'Nie udało się pobrać analizy AI.');
    current = (result.data as Row | null) || null;
  }
  const names = await employeeNames(ctx.supabase, list.map((row) => row.created_by));
  const canEdit = websiteAccess(ctx).canEdit;
  return {
    site: site.key,
    canRun: canEdit && Boolean(process.env.OPENAI_API_KEY),
    runProblem: !canEdit ? 'Analizę uruchamia osoba z uprawnieniem do edycji strony WWW.' : !process.env.OPENAI_API_KEY ? 'Analiza AI wymaga konfiguracji OPENAI_API_KEY po stronie serwera.' : null,
    reports: list.map((row) => ({ id: String(row.id), createdAt: text(row.created_at), status: statusOf(row).status, createdByName: row.created_by ? names.get(String(row.created_by).toLowerCase()) || null : null })),
    current: current ? reportDTO(current, names) : null,
  };
}

/**
 * POST op=seoAiRun — start analizy: wpis „w toku” i praca w tle (kilka minut — dłużej niż limity pośredników HTTP); klient
 * odpytuje op=seoAi, aż analiza będzie gotowa. Gdy inna analiza jest w toku — zwraca ją zamiast startować drugą.
 */
export async function seoAiRun(ctx: NativeContext, siteKey?: string | null) {
  if (!websiteAccess(ctx).canEdit) fail('Analizę uruchamia osoba z uprawnieniem do edycji strony WWW.', 403);
  if (!process.env.OPENAI_API_KEY) fail('Analiza AI wymaga konfiguracji OPENAI_API_KEY po stronie serwera.', 503);
  const { site, sites } = await seoSite(ctx.supabase, siteKey);
  const access = await googleAccessFor(site, sites);
  if (!('accessToken' in access)) fail(`Analiza wymaga połączenia z Google Search Console: ${access.error}`, 409);
  const running = await ctx.supabase.from('seo_ai_reports').select('id').eq('site', site.key).eq('status', 'running')
    .gte('created_at', new Date(Date.now() - RUN_LIMIT_MS).toISOString()).limit(1);
  if (running.data?.length) return seoAiReports(ctx, String((running.data[0] as Row).id), site.key);

  // Okres: 28 dni kończące się 3 dni temu (Search Console ma opóźnienie) i poprzednie 28 dni.
  const end = shift(new Date(), -3);
  const start = shift(end, -27);
  const range = { startDate: day(start), endDate: day(end) };
  const { data: created, error } = await ctx.supabase.from('seo_ai_reports')
    .insert({ site: site.key, period_start: range.startDate, period_end: range.endDate, model: MODEL(), status: 'running' }).select('id').single();
  check(error, 'Nie udało się rozpocząć analizy AI.');
  const id = String((created as Row).id);
  const admin = createSupabaseAdminClient();
  void analyse(ctx, access.accessToken, access.siteUrl, start, end, site)
    .then(({ data, report }) => admin.from('seo_ai_reports').update({ status: 'ready', data, report, finished_at: new Date().toISOString() }).eq('id', id))
    .catch((cause) => admin.from('seo_ai_reports').update({
      status: 'failed', finished_at: new Date().toISOString(),
      error: (cause instanceof Error && cause.message ? cause.message : 'Analiza nie powiodła się.').slice(0, 2000),
    }).eq('id', id))
    .catch((cause) => console.error('[seo-ai] zapis wyniku', cause));
  return seoAiReports(ctx, id, site.key);
}

/** Zebranie danych (Search Console, treść stron, konkurencja) i analiza AI — wynik do zapisania w raporcie. */
async function analyse(ctx: NativeContext, accessToken: string, siteUrl: string, start: Date, end: Date, site: SeoSite): Promise<{ data: Row; report: SeoAiReport }> {
  const access = { accessToken, siteUrl };
  const profile = siteProfile(site);
  const isBrand = (query: string) => profile.brand.test(query);
  const ownUrl = (url: string) => hostKey(url) === site.key;
  // Ścieżka adresu tej domeny; adresy innych domen właściwości (np. subdomeny) — pełny adres.
  const path = (url: string) => (ownUrl(url) ? pathOf(url) || url : url);
  const previousEnd = shift(start, -1);
  const previousStart = shift(previousEnd, -27);
  const range = { startDate: day(start), endDate: day(end) };
  const [pages, queries, pairs, previousPages, sitemap, indexRows] = await Promise.all([
    searchAnalytics(access.accessToken, access.siteUrl, { ...range, dimensions: ['page'], rowLimit: 500 }),
    searchAnalytics(access.accessToken, access.siteUrl, { ...range, dimensions: ['query'], rowLimit: 500 }),
    searchAnalytics(access.accessToken, access.siteUrl, { ...range, dimensions: ['query', 'page'], rowLimit: 1000 }),
    searchAnalytics(access.accessToken, access.siteUrl, { startDate: day(previousStart), endDate: day(previousEnd), dimensions: ['page'], rowLimit: 500 }),
    siteUrls(site),
    ctx.supabase.from('seo_index_requests').select('url, google_verdict, google_state').eq('site', site.key),
  ]);

  const byPage = new Map(pages.map((row) => [row.keys[0], row]));
  const previousByPage = new Map(previousPages.map((row) => [row.keys[0], row]));
  const totals = (rows: Gsc[]) => ({ clicks: rows.reduce((sum, row) => sum + row.clicks, 0), impressions: rows.reduce((sum, row) => sum + row.impressions, 0) });
  const sitemapSet = new Set(sitemap.map((item) => item.url));
  const zeroImpressions = sitemap.filter((item) => !byPage.has(item.url));
  const notIndexed = ((indexRows.data || []) as Row[]).filter((row) => row.google_verdict && row.google_verdict !== 'PASS').map((row) => ({ page: path(text(row.url)), state: text(row.google_state) }));
  const opportunities = pairs.filter((row) => row.position >= 7 && row.position <= 25 && row.impressions >= 15 && !isBrand(row.keys[0]))
    .sort((a, b) => b.impressions - a.impressions).slice(0, 40)
    .map((row) => ({ query: row.keys[0], page: path(row.keys[1]), impressions: row.impressions, clicks: row.clicks, position: round(row.position) }));
  const lowCtr = pages.filter((row) => row.position <= 8 && row.impressions >= 50 && row.ctr < 0.02)
    .sort((a, b) => b.impressions - a.impressions).slice(0, 15)
    .map((row) => ({ page: path(row.keys[0]), impressions: row.impressions, clicks: row.clicks, ctr: round(row.ctr * 100), position: round(row.position) }));
  const topQueries = queries.slice(0, 60).map((row) => ({ query: row.keys[0], clicks: row.clicks, impressions: row.impressions, ctr: round(row.ctr * 100), position: round(row.position), brand: isBrand(row.keys[0]) }));
  const pageRows = pages.slice(0, 60).map((row) => {
    const before = previousByPage.get(row.keys[0]);
    return { page: path(row.keys[0]), clicks: row.clicks, impressions: row.impressions, position: round(row.position), clicksBefore: before?.clicks ?? 0, impressionsBefore: before?.impressions ?? 0, inSitemap: sitemapSet.has(row.keys[0]) };
  });

  // Treść stron: strona główna, huby, poradniki, najczęściej wyświetlane i próbka stron bez wyświetleń (po kilka z każdej sekcji).
  const must = sitemap.filter((item) => (site.own ? /^\/(?:$|obszar-dzialania|poradniki)/.test(path(item.url))
    : path(item.url).split('/').filter(Boolean).length <= 1)).map((item) => item.url);
  const top = pages.slice(0, 15).map((row) => row.keys[0]).filter(ownUrl);
  const groups = new Map<string, string[]>();
  for (const item of zeroImpressions) groups.set(item.group, [...(groups.get(item.group) || []), item.url]);
  const quiet = Array.from(groups.values()).flatMap((urls) => urls.slice(0, 3));
  const sample = Array.from(new Set([...must, ...top, ...quiet])).slice(0, 36);
  const facts = await inBatches(sample, 6, pageFacts);
  const contentRows = facts.map((item) => ({ page: path(item.url), status: item.status, words: item.words, title: item.title, description: item.description, h1: item.h1, h2: item.h2 }));

  // Konkurencja: wyszukiwanie w sieci dla kilku fraz bliskich 1. strony (bez marki). Błąd nie przerywa analizy.
  const competitorQueries = Array.from(new Set([
    ...opportunities.map((row) => row.query),
    ...profile.queries,
    ...topQueries.filter((row) => !row.brand).map((row) => row.query),
  ])).slice(0, 5);
  let competitorResearch = '';
  let competitorProblem: string | null = null;
  try {
    competitorResearch = await openai({
      tools: [{ type: 'web_search' }],
      input: [
        { role: 'system', content: `Jesteś analitykiem SEO. Dla każdej frazy wyszukaj w sieci (Polska, język polski) i wypisz 3–5 najlepiej widocznych stron firm z tej samej branży (poza ${site.key}): nazwa, adres strony, czym wyróżnia się treść (sekcje, długość, realizacje, FAQ, lokalne informacje, zdjęcia). Pisz zwięźle po polsku. Nie zgaduj pozycji w Google — opisz, co widać.` },
        { role: 'user', content: `Frazy:\n${competitorQueries.map((query) => `- ${query}`).join('\n')}` },
      ],
    }, 120_000);
  } catch (error) {
    competitorProblem = error instanceof Error ? error.message : 'Wyszukiwanie w sieci nie powiodło się.';
  }

  const data = {
    period: { start: range.startDate, end: range.endDate, previousStart: day(previousStart), previousEnd: day(previousEnd) },
    totals: totals(pages), previousTotals: totals(previousPages),
    sitemap: { urls: sitemap.length, withoutImpressions: zeroImpressions.length, notIndexed },
    topQueries, pageRows, opportunities, lowCtr, content: contentRows, competitorQueries, competitorProblem,
  };

  let raw = '';
  try {
    raw = await openai({
      input: [
        { role: 'system', content: `Jesteś doświadczonym specjalistą SEO. Analizujesz stronę https://${site.key}. ${profile.facts} ${RULES} Odpowiadasz po polsku, konkretnie, z liczbami z danych. ${site.own
          ? 'Rekomendacje muszą być wykonalne w CRM (Poradniki, Realizacje, Wygląd marki, edycja metadanych i treści stron, „SEO i indeksowanie”).'
          : `Strona ${site.key} działa poza CRM — rekomendacje dotyczą treści, metadanych i struktury tej strony (zmiany w jej kodzie lub panelu); typ „poradnik” oznacza artykuł na tej stronie.`} Wnioski z konkurencji opieraj wyłącznie na przekazanych wynikach wyszukiwania; jeśli ich brak — zwróć pustą listę konkurencji.` },
        { role: 'user', content: `Dane (JSON):\n${JSON.stringify(data).slice(0, 90_000)}\n\nWyniki wyszukiwania konkurencji:\n${competitorResearch ? competitorResearch.slice(0, 20_000) : '(brak)'}` },
      ],
      text: { format: { type: 'json_schema', name: 'seo_report', strict: true, schema: REPORT_SCHEMA } },
    }, 240_000);
  } catch (error) {
    fail(`Analiza AI nie powiodła się: ${error instanceof Error ? error.message : 'brak odpowiedzi'}.`, 502);
  }
  let report: SeoAiReport;
  try {
    const parsed = JSON.parse(raw) as SeoAiReport;
    report = {
      summary: text(parsed.summary), priorities: (parsed.priorities || []).slice(0, 8), thinContent: (parsed.thinContent || []).slice(0, 10),
      titleFixes: (parsed.titleFixes || []).slice(0, 10), contentIdeas: (parsed.contentIdeas || []).slice(0, 8),
      competitors: competitorResearch ? (parsed.competitors || []).slice(0, 8) : [],
    };
  } catch {
    fail('Analiza AI zwróciła niepełny wynik — spróbuj ponownie.', 502);
  }
  return { data, report };
}
