import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { NativeContext } from './auth';
import { websiteAccess } from './website';
import { createSupabaseAdminClient } from '@/lib/supabase/admin.server';
import { googleSearchConsoleAccess } from '@/lib/marketing/sync.server';
import { check, employeeNames, fail, text, type Row } from '@/lib/social/socialCommon.server';
import { SITE } from '@/lib/SEO/site';
import { pathLabel } from '@/lib/SEO/breadcrumbs';
import { cityIndexGate, type CityOffer } from '@/lib/SEO/cityIndexing.server';
import { GET as sitemapPages } from '@/app/(sitemaps)/sitemap-pages.xml/route';
import { GET as sitemapAgency } from '@/app/(sitemaps)/sitemap-agencja-eventowa.xml/route';
import { GET as sitemapPortfolio } from '@/app/(sitemaps)/sitemap-portfolio.xml/route';
import { GET as sitemapServices } from '@/app/(sitemaps)/sitemap-uslugi.xml/route';
import { GET as sitemapConferences } from '@/app/(sitemaps)/sitemap-konferencje.xml/route';
import { GET as sitemapCasino } from '@/app/(sitemaps)/sitemap-kasyno.xml/route';
import { GET as sitemapStage } from '@/app/(sitemaps)/sitemap-technika-sceniczna.xml/route';
import { GET as sitemapThemed } from '@/app/(sitemaps)/sitemap-wieczory-tematyczne.xml/route';
import { GET as sitemapQuizzes } from '@/app/(sitemaps)/sitemap-quizy.xml/route';

/*
 * Strona → „SEO i indeksowanie” (CRM `/crm/page/seo`, Mac — zakładka Strony):
 *  - Indeksowanie: wszystkie adresy z map strony (te same funkcje co /sitemap-*.xml — jedno źródło), stan zgłoszenia w Google
 *    Search Console („Sprawdź adres URL” → „Poproś o zindeksowanie” — ręcznie, Google nie udostępnia tego przez API dla zwykłych
 *    stron) i — gdy Google jest połączony z marką — stan indeksu z URL Inspection API (zindeksowana, wykryta, odrzucona…).
 *    Zmiana strony po zgłoszeniu (lastmod z mapy) wraca adres na listę „do zgłoszenia”.
 *  - SEO: lista kontrolna — połączenie z Search Console, strona główna (tytuł, opis, miniaturka, ikona), metadane podstron,
 *    strony miast w indeksie, realizacje bez miasta, poradniki.
 *  - Harmonogram zgłoszeń (codzienna lista stron według znaczenia dla ruchu) — `websiteSeoSchedule.server.ts`; korzysta
 *    z funkcji poniżej (adresy i stan, sprawdzenie w Google, dzień w czasie polskim).
 *  - Strony marek (u350): każda marka z adresem www w „Moje firmy” to osobna domena i osobna właściwość Search Console
 *    (mavinci.pl — ta aplikacja, mapy strony z kodu; eventrulers.pl, nastrojowo-event.pl… — osobne strony, adresy z ich
 *    /sitemap.xml). Google: połączenie marki, a bez niego — konto Google marki MAVINCI, jeśli ma tę domenę w Search Console.
 */

/** new — nowa albo zmieniona w ostatnich 30 dniach (pilne), changed — zmieniona po zgłoszeniu (pilne), stale — w indeksie, ale
 * zmieniona po ostatnim pobraniu przez Google (pilne), problem — nie ma jej w Google (pilne), unknown — starsza strona, nigdy
 * niezgłaszana z CRM, requested — zgłoszona, indexed — w indeksie Google w aktualnej wersji. */
export type SeoUrlStatus = 'new' | 'changed' | 'stale' | 'requested' | 'indexed' | 'problem' | 'unknown';
export type SeoUrl = {
  url: string; path: string; group: string; lastmod: string | null; status: SeoUrlStatus;
  requestedAt: string | null; requestedByName: string | null;
  google: SeoGoogle | null;
};
/** Ostatnie sprawdzenie w Google (URL Inspection API): werdykt, stan indeksu, ostatnie pobranie, pobranie strony, zgoda na
 * indeksowanie, robots.txt i adres kanoniczny wybrany przez Google. */
export type SeoGoogle = {
  verdict: string | null; state: string | null; lastCrawl: string | null; checkedAt: string | null;
  fetchState: string | null; indexingState: string | null; robotsState: string | null; canonical: string | null;
};
export type SeoCheck = { id: string; level: 'ok' | 'warning' | 'problem'; title: string; detail: string; href: string | null };

export const DAILY_LIMIT = 10;
const RECENT_DAYS = 30;
const SITEMAP_FILES = [
  ['sitemap.xml', 'Mapa strony (indeks — tę wysyłasz do Google)'], ['sitemap-pages.xml', 'Strony'], ['sitemap-agencja-eventowa.xml', 'Agencja eventowa'],
  ['sitemap-uslugi.xml', 'Usługi'], ['sitemap-portfolio.xml', 'Portfolio'], ['sitemap-konferencje.xml', 'Konferencje'],
  ['sitemap-technika-sceniczna.xml', 'Technika sceniczna'], ['sitemap-wieczory-tematyczne.xml', 'Wieczory tematyczne'],
  ['sitemap-kasyno.xml', 'Kasyno'], ['sitemap-quizy.xml', 'Quizy'], ['image-sitemap.xml', 'Zdjęcia'], ['robots.txt', 'robots.txt'],
] as const;
const SITEMAPS: Array<[string, () => Promise<Response>]> = [
  ['Strony', sitemapPages], ['Agencja eventowa', sitemapAgency], ['Usługi', sitemapServices], ['Portfolio', sitemapPortfolio],
  ['Konferencje', sitemapConferences], ['Technika sceniczna', sitemapStage], ['Wieczory tematyczne', sitemapThemed],
  ['Kasyno', sitemapCasino], ['Quizy', sitemapQuizzes],
];
const OFFERS: CityOffer[] = ['konferencje', 'technika-sceniczna', 'kasyno', 'wieczory-tematyczne'];

const decode = (value: string) => value.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");

/** Adresy z map strony (bez duplikatów; kolejność — mapy jak wyżej). */
export async function sitemapUrls() {
  const lists = await Promise.all(SITEMAPS.map(async ([group, load]) => {
    try {
      const xml = await (await load()).text();
      return Array.from(xml.matchAll(/<url>([\s\S]*?)<\/url>/g)).map((match) => {
        const loc = /<loc>([\s\S]*?)<\/loc>/.exec(match[1])?.[1]?.trim();
        const lastmod = /<lastmod>([\s\S]*?)<\/lastmod>/.exec(match[1])?.[1]?.trim() || null;
        return loc ? { url: decode(loc), group, lastmod } : null;
      }).filter((item): item is { url: string; group: string; lastmod: string | null } => Boolean(item));
    } catch {
      return [];
    }
  }));
  const seen = new Set<string>();
  return lists.flat().filter((item) => item.url.startsWith(SITE.url) && !seen.has(item.url) && Boolean(seen.add(item.url)));
}

/** Domena bez „www.” z adresu albo wpisu „www.eventrulers.pl” (pusty tekst — nieprawidłowy adres). */
export function hostKey(value: string): string {
  try {
    const host = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`).host.toLowerCase().replace(/^www\./, '');
    // Tylko nazwy domen (bez adresów IP, localhost i portów).
    return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host) && !/^[\d.]+$/.test(host) ? host : '';
  } catch {
    return '';
  }
}
/** Ścieżka adresu bez końcowego „/” (strona główna — „/”). */
export function pathOf(url: string): string {
  try {
    return new URL(url).pathname.replace(/\/+$/, '') || '/';
  } catch {
    return '';
  }
}

const OWN_KEY = hostKey(SITE.url);

/** Strona marki: `key` — domena bez „www.”, `origin` — adres z „Moje firmy”, `own` — mavinci.pl (ta aplikacja). */
export type SeoSite = { key: string; companyId: string; name: string; origin: string; own: boolean };

/** Strony marek z „Moje firmy” (aktywne, z adresem www); mavinci.pl zawsze pierwsza. */
export async function seoSites(client: SupabaseClient): Promise<SeoSite[]> {
  const { data } = await client.from('my_companies').select('id, name, website, is_default, is_active').order('is_default', { ascending: false });
  const rows = (data || []) as Row[];
  const sites = new Map<string, SeoSite>();
  for (const row of rows) {
    const website = text(row.website).trim();
    const key = website ? hostKey(website) : '';
    if (!key || row.is_active === false || sites.has(key)) continue;
    const own = key === OWN_KEY;
    const host = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`).host.toLowerCase();
    sites.set(key, { key, companyId: text(row.id), name: text(row.name) || key, origin: own ? SITE.url : `https://${host}`, own });
  }
  // Bez wpisu mavinci.pl w „Moje firmy” — marka domyślna (jak dotąd).
  const main = sites.get(OWN_KEY) || { key: OWN_KEY, companyId: text(rows[0]?.id), name: text(rows[0]?.name) || 'MAVINCI', origin: SITE.url, own: true };
  return [main, ...Array.from(sites.values()).filter((site) => !site.own).sort((a, b) => a.name.localeCompare(b.name, 'pl'))];
}

/** Wybrana strona (domyślnie mavinci.pl) i lista stron marek. */
export async function seoSite(client: SupabaseClient, key?: string | null): Promise<{ site: SeoSite; sites: SeoSite[] }> {
  const sites = await seoSites(client);
  const wanted = hostKey(text(key)) || OWN_KEY;
  const site = sites.find((item) => item.key === wanted);
  if (!site) fail('Nie ma takiej strony marki — dodaj adres www marki w „Moje firmy”.', 404);
  return { site, sites };
}

/** Marka strony mavinci.pl — do połączenia z Google (zgodność z wcześniejszymi wywołaniami). */
export async function siteCompanyId(client: SupabaseClient): Promise<string | null> {
  return (await seoSites(client))[0]?.companyId || null;
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url, {
    cache: 'no-store', redirect: 'follow', signal: AbortSignal.timeout(15_000), headers: { 'User-Agent': 'MAVINCI-CRM-SEO/1.0' },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.text()).slice(0, 5_000_000);
}

/** Sekcja adresu na liście („Strona główna”, „Usługi”, „Atrakcje”…). */
const groupOf = (url: string) => {
  const first = pathOf(url).split('/').filter(Boolean)[0];
  return first ? pathLabel(first) : 'Strona główna';
};

/**
 * Adresy strony marki spoza tej aplikacji: /sitemap.xml (także indeks map — do 20 map), a bez niego mapy z robots.txt
 * („Sitemap:”). Tylko adresy tej domeny, bez duplikatów, najwyżej 2000.
 */
export async function externalSitemapUrls(site: SeoSite) {
  const queue = [`${site.origin}/sitemap.xml`];
  const visited = new Set<string>();
  const seen = new Set<string>();
  const out: Array<{ url: string; group: string; lastmod: string | null }> = [];
  let robotsRead = false;
  while (visited.size < 20) {
    if (!queue.length) {
      if (robotsRead || out.length) break;
      robotsRead = true;
      const robots = await fetchText(`${site.origin}/robots.txt`).catch(() => '');
      for (const match of robots.matchAll(/^\s*sitemap:\s*(\S+)/gim)) if (hostKey(match[1]) === site.key) queue.push(match[1]);
      continue;
    }
    const address = queue.shift() as string;
    if (visited.has(address)) continue;
    visited.add(address);
    const xml = await fetchText(address).catch(() => '');
    if (/<sitemapindex/i.test(xml)) {
      for (const match of xml.matchAll(/<sitemap>[\s\S]*?<loc>([\s\S]*?)<\/loc>/g)) {
        const child = decode(match[1].replace(/<!\[CDATA\[|\]\]>/g, '').trim());
        if (hostKey(child) === site.key) queue.push(child);
      }
      continue;
    }
    for (const match of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
      const loc = decode((/<loc>([\s\S]*?)<\/loc>/.exec(match[1])?.[1] || '').replace(/<!\[CDATA\[|\]\]>/g, '').trim());
      const lastmod = /<lastmod>([\s\S]*?)<\/lastmod>/.exec(match[1])?.[1]?.trim() || null;
      if (!loc.startsWith('https://') || hostKey(loc) !== site.key || seen.has(loc)) continue;
      seen.add(loc);
      out.push({ url: loc, group: groupOf(loc), lastmod });
    }
  }
  return out.slice(0, 2000);
}

/** Adresy strony: mavinci.pl — mapy z kodu tej aplikacji, pozostałe — mapa strony marki. */
export function siteUrls(site: SeoSite) {
  return site.own ? sitemapUrls() : externalSitemapUrls(site);
}

/** Adres strony głównej do wyświetlenia i wysyłania mapy: z mapy strony (adres kanoniczny), inaczej z „Moje firmy”. */
const canonicalOrigin = (site: SeoSite, urls: Array<{ url: string }>) => {
  if (site.own) return SITE.url;
  try {
    return urls.length ? new URL(urls[0].url).origin : site.origin;
  } catch {
    return site.origin;
  }
};

export type SeoGoogleAccess = { accessToken: string; siteUrl: string; canWrite: boolean; via: string | null };

/** Właściwość Search Console tej domeny na koncie Google (domena „sc-domain:” albo adres https / http). */
async function findProperty(accessToken: string, key: string): Promise<string | null> {
  try {
    const response = await fetch('https://www.googleapis.com/webmasters/v3/sites', {
      headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store', signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return null;
    const payload = await response.json() as Row;
    const entries = ((payload.siteEntry || []) as Row[])
      .filter((entry) => text(entry.permissionLevel) !== 'siteUnverifiedUser').map((entry) => text(entry.siteUrl));
    const prefixes = entries.filter((entry) => !entry.startsWith('sc-domain:') && hostKey(entry) === key);
    return entries.find((entry) => entry === `sc-domain:${key}`) || prefixes.find((entry) => entry.startsWith('https://')) || prefixes[0] || null;
  } catch {
    return null;
  }
}

/**
 * Dostęp do Search Console dla strony: połączenie Google marki (właściwość wybrana w ustawieniach marketingu), a gdy marka
 * nie ma własnego połączenia — konto Google marki MAVINCI, jeśli ma tę domenę w Search Console (`via` — nazwa tej marki).
 */
export async function googleAccessFor(site: SeoSite, sites: SeoSite[]): Promise<SeoGoogleAccess | { error: string }> {
  const message = (cause: unknown) => (cause instanceof Error && cause.message ? cause.message : 'Brak połączenia z Google.');
  const own = site.companyId
    ? await googleSearchConsoleAccess(site.companyId).catch((cause) => ({ error: message(cause) }))
    : { error: 'Nie znaleziono marki strony www.' };
  if ('accessToken' in own) return { ...own, via: null };
  const main = sites.find((item) => item.own);
  if (site.own || !main?.companyId || main.companyId === site.companyId) return own;
  const base = await googleSearchConsoleAccess(main.companyId).catch((cause) => ({ error: message(cause) }));
  if (!('accessToken' in base)) return { error: `Połącz Google w ustawieniach marketingu marki ${site.name} albo ${main.name}.` };
  const property = await findProperty(base.accessToken, site.key);
  if (!property) {
    return { error: `Konto Google połączone z marką ${main.name} nie ma w Search Console domeny ${site.key} — dodaj tam to konto albo połącz Google w marce ${site.name}.` };
  }
  return { accessToken: base.accessToken, siteUrl: property, canWrite: base.canWrite, via: main.name };
}

export const time = (value: string | null | undefined) => (value ? Date.parse(value) || 0 : 0);

const WARSAW_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit' });
/** Dzień w czasie polskim (RRRR-MM-DD) — dzienny limit zgłoszeń i lista dnia. */
export const warsawDay = (value: Date | string | number = new Date()) => WARSAW_DAY.format(typeof value === 'object' ? value : new Date(value));

export function statusOf(lastmod: string | null, requestedAt: string | null, google: SeoUrl['google']): SeoUrlStatus {
  const changed = time(lastmod);
  if (google?.verdict === 'PASS' && (!changed || time(google.lastCrawl) >= changed)) return 'indexed';
  if (requestedAt && (!changed || time(requestedAt) >= changed)) return 'requested';
  if (requestedAt) return 'changed';
  if (google?.verdict && google.verdict !== 'PASS') return 'problem';
  if (google?.verdict === 'PASS') return 'stale';
  return changed && Date.now() - changed <= RECENT_DAYS * 86_400_000 ? 'new' : 'unknown';
}

export const URGENT: SeoUrlStatus[] = ['new', 'changed', 'stale', 'problem'];

type GoogleSitemap = { path: string; lastSubmitted: string | null; lastDownloaded: string | null; pending: boolean; errors: number; warnings: number; submitted: number; indexed: number | null };

/** Stan map strony w Google Search Console (wysłane, pobrane, błędy, liczba adresów). */
async function googleSitemaps(accessToken: string, siteUrl: string): Promise<GoogleSitemap[] | null> {
  try {
    const response = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/sitemaps`, {
      headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store', signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return null;
    const payload = await response.json() as Row;
    return ((payload.sitemap || []) as Row[]).map((item) => {
      const contents = (Array.isArray(item.contents) ? item.contents : []) as Row[];
      const indexedValues = contents.map((content) => content.indexed).filter((value) => value !== undefined && value !== null);
      return {
        path: text(item.path), lastSubmitted: text(item.lastSubmitted) || null, lastDownloaded: text(item.lastDownloaded) || null,
        pending: item.isPending === true, errors: Number(item.errors || 0), warnings: Number(item.warnings || 0),
        submitted: contents.reduce((sum, content) => sum + Number(content.submitted || 0), 0),
        indexed: indexedValues.length ? indexedValues.reduce((sum: number, value) => sum + Number(value), 0) : null,
      };
    });
  } catch {
    return null;
  }
}

type GoogleState = { connected: boolean; problem: string | null; property: string | null; via: string | null };

function googleCheck(google: GoogleState): SeoCheck {
  return google.connected
    ? { id: 'google', level: 'ok', title: 'Google Search Console połączony',
      detail: `Właściwość ${google.property}${google.via ? ` (konto Google marki ${google.via})` : ''}. Stan indeksu adresów sprawdzisz przyciskiem „Sprawdź w Google”.`, href: null }
    : { id: 'google', level: 'problem', title: 'Brak połączenia z Google Search Console',
      detail: `${google.problem || 'Połącz Google w ustawieniach marketingu.'} Bez tego nie widać, które adresy są w indeksie, ani wyników wyszukiwania marki.`, href: '/crm/page?tab=marketing' };
}

function indexingCheck(urls: SeoUrl[]): SeoCheck {
  const waiting = urls.filter((item) => URGENT.includes(item.status)).length;
  const unknown = urls.filter((item) => item.status === 'unknown').length;
  return { id: 'indexing', level: waiting ? 'warning' : 'ok', title: `Pilne do zgłoszenia w Google: ${waiting}`,
    detail: `Nowe i zmienione w ostatnich ${RECENT_DAYS} dniach strony, zmienione po zgłoszeniu i odrzucone przez Google — zgłoś je najpierw (Google przyjmuje ok. ${DAILY_LIMIT} zgłoszeń dziennie). Starsze, nigdy niezgłaszane z CRM: ${unknown} — Google zwykle zna je z mapy strony.`, href: null };
}

/** Strona główna strony marki: tytuł, opis, miniaturka linku, adres kanoniczny (odczyt HTML). */
async function homeFacts(url: string) {
  try {
    const html = (await fetchText(url)).slice(0, 1_500_000);
    const meta = (name: string) => decode(new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]+content=["']([^"']*)["']`, 'i').exec(html)?.[1]
      || new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:name|property)=["']${name}["']`, 'i').exec(html)?.[1] || '').trim();
    return {
      ok: true,
      title: decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || '').replace(/\s+/g, ' ').trim(),
      description: meta('description'), image: meta('og:image'),
      canonical: /<link[^>]+rel=["']canonical["'][^>]*>/i.test(html),
    };
  } catch {
    return { ok: false, title: '', description: '', image: '', canonical: false };
  }
}

/** Lista kontrolna strony marki spoza tej aplikacji: Google, strona główna, mapa strony, pilne zgłoszenia. */
async function externalChecks(site: SeoSite, urls: SeoUrl[], google: GoogleState, sitemaps: GoogleSitemap[] | null, origin: string): Promise<SeoCheck[]> {
  const checks: SeoCheck[] = [googleCheck(google)];
  const home = await homeFacts(`${origin}/`);
  const issues = !home.ok ? ['strona główna nie odpowiada'] : [
    !home.title ? 'brak tytułu' : home.title.length > 70 ? `tytuł ma ${home.title.length} znaków (Google pokazuje ok. 60)` : '',
    !home.description ? 'brak opisu (meta description)' : home.description.length > 165 || home.description.length < 70 ? `opis ma ${home.description.length} znaków (najlepiej 120–160)` : '',
    !home.image ? 'brak miniaturki linku (og:image)' : '',
    !home.canonical ? 'brak adresu kanonicznego' : '',
  ].filter(Boolean);
  checks.push({ id: 'home', level: issues.length ? 'warning' : 'ok', title: 'Strona główna — tytuł, opis, miniaturka',
    detail: issues.length ? `Do poprawy: ${issues.join('; ')}. Zmienisz w kodzie lub panelu strony ${site.key} (poza CRM).` : `Tytuł, opis, miniaturka linku i adres kanoniczny ustawione${home.title ? ` („${home.title}”)` : ''}.`,
    href: null });
  const known = sitemaps?.find((item) => hostKey(item.path) === site.key) || sitemaps?.[0] || null;
  checks.push(!urls.length
    ? { id: 'sitemap', level: 'problem', title: 'Brak mapy strony', detail: `Nie udało się odczytać ${origin}/sitemap.xml ani mapy z robots.txt — bez mapy CRM nie zna adresów strony, a Google znajduje je wolniej.`, href: null }
    : { id: 'sitemap', level: sitemaps && !known ? 'warning' : 'ok', title: `Mapa strony: ${urls.length} adresów`,
      detail: !sitemaps ? 'Stan mapy w Google zobaczysz po połączeniu Google.'
        : known ? `Google ma mapę ${known.path}${known.errors ? ` — błędy: ${known.errors}` : ''}.` : 'Google nie ma jeszcze mapy tej strony — wyślij ją niżej (Mapa strony).', href: null });
  checks.push(indexingCheck(urls));
  return checks;
}

async function seoChecks(urls: SeoUrl[], google: GoogleState): Promise<SeoCheck[]> {
  const admin = createSupabaseAdminClient();
  const [globalRes, homeRes, metaRes, portfolioRes, articlesRes, placesRes, gate] = await Promise.all([
    admin.from('schema_org_global').select('default_image, favicon_url').limit(1).maybeSingle(),
    admin.from('schema_org_page_metadata').select('title, description, og_image').eq('page_slug', 'home').limit(1).maybeSingle(),
    admin.from('schema_org_page_metadata').select('page_slug, title, description').eq('is_active', true),
    admin.from('portfolio_projects').select('event_city_slug').not('slug', 'is', null),
    admin.from('site_articles').select('published_at').eq('status', 'published').order('published_at', { ascending: false }),
    admin.from('schema_org_places').select('locality').eq('is_global', true).eq('is_active', true),
    cityIndexGate(),
  ]);
  const checks: SeoCheck[] = [googleCheck(google)];

  const home = (homeRes.data || {}) as Row;
  const global = (globalRes.data || {}) as Row;
  const homeTitle = text(home.title) || SITE.title;
  const homeDescription = text(home.description) || SITE.description;
  const homeIssues = [
    homeTitle.length > 70 ? `tytuł ma ${homeTitle.length} znaków (Google pokazuje ok. 60)` : '',
    homeDescription.length > 165 || homeDescription.length < 70 ? `opis ma ${homeDescription.length} znaków (najlepiej 120–160)` : '',
    !text(home.og_image) && !text(global.default_image) ? 'brak miniaturki linku (og:image) — wklejony link pokazuje logo CRM' : '',
    !text(global.favicon_url) ? 'ikona strony domyślna (podpis)' : '',
  ].filter(Boolean);
  checks.push({ id: 'home', level: homeIssues.length ? 'warning' : 'ok', title: 'Strona główna — tytuł, opis, miniaturka, ikona',
    detail: homeIssues.length ? `Do poprawy: ${homeIssues.join('; ')}. Zmienisz w Marketing → Social media → Wygląd marki.` : 'Tytuł, opis, miniaturka linku i ikona strony ustawione.',
    href: '/crm/marketing/social' });

  const meta = (metaRes.data || []) as Row[];
  const longTitles = meta.filter((row) => text(row.title).length > 70).map((row) => text(row.page_slug));
  const badDescriptions = meta.filter((row) => { const length = text(row.description).length; return length === 0 || length > 170; }).map((row) => text(row.page_slug));
  const titles = new Map<string, string[]>();
  for (const row of meta) if (text(row.title)) titles.set(text(row.title), [...(titles.get(text(row.title)) || []), text(row.page_slug)]);
  const duplicates = Array.from(titles.values()).filter((slugs) => slugs.length > 1).flat();
  const metaIssues = [
    longTitles.length ? `${longTitles.length} za długich tytułów (np. ${longTitles.slice(0, 3).join(', ')})` : '',
    badDescriptions.length ? `${badDescriptions.length} opisów pustych albo za długich (np. ${badDescriptions.slice(0, 3).join(', ')})` : '',
    duplicates.length ? `${duplicates.length} podstron z powtórzonym tytułem (np. ${duplicates.slice(0, 3).join(', ')})` : '',
  ].filter(Boolean);
  checks.push({ id: 'meta', level: metaIssues.length ? 'warning' : 'ok', title: `Metadane podstron (${meta.length})`,
    detail: metaIssues.length ? `${metaIssues.join('; ')}. Popraw w trybie edycji strony (Metadane strony).` : 'Tytuły i opisy podstron mają dobrą długość i się nie powtarzają.', href: null });

  const places = ((placesRes.data || []) as Row[]).map((row) => text(row.locality)).filter(Boolean);
  const total = places.length * OFFERS.length;
  const indexed = places.reduce((sum, city) => sum + OFFERS.filter((offer) => gate(offer, city)).length, 0);
  checks.push({ id: 'cities', level: 'ok', title: `Strony ofert w miastach: ${indexed} z ${total} w indeksie`,
    detail: 'W indeksie: Warmia i Mazury — wszystkie oferty; Pomorskie, Mazowieckie, Kujawsko-pomorskie — konferencje i technika sceniczna; każde miasto z własną treścią albo realizacją. Pozostałe działają bez indeksowania (unikamy stron-kopii) i wrócą same po dodaniu treści albo realizacji z miasta.', href: '/obszar-dzialania' });

  const portfolio = (portfolioRes.data || []) as Row[];
  const withoutCity = portfolio.filter((row) => !text(row.event_city_slug)).length;
  checks.push({ id: 'portfolio', level: portfolio.length < 15 || withoutCity ? 'warning' : 'ok', title: `Realizacje: ${portfolio.length}, bez miasta: ${withoutCity}`,
    detail: 'Realizacje z miastem trafiają na strony miast i województw i budują wiarygodność. Dodawaj realizację po każdym evencie („Dodaj realizację do portfolio” w zrealizowanym evencie).', href: '/crm/marketing/portfolio' });

  const articles = (articlesRes.data || []) as Row[];
  const last = text(articles[0]?.published_at) || null;
  const stale = !last || Date.now() - time(last) > 45 * 86_400_000;
  checks.push({ id: 'articles', level: stale ? 'warning' : 'ok', title: `Poradniki: ${articles.length}`,
    detail: last ? `Ostatni opublikowany ${new Date(last).toLocaleDateString('pl-PL')}. Najlepiej jeden nowy poradnik w miesiącu.` : 'Brak opublikowanych poradników — zacznij od „Szkic z AI” w Marketing → Poradniki.', href: '/crm/marketing/poradniki' });

  checks.push(indexingCheck(urls));
  return checks;
}

const REQUEST_COLUMNS = 'url, requested_at, requested_by, google_verdict, google_state, google_last_crawl, google_checked_at, '
  + 'google_fetch_state, google_indexing_state, google_robots_state, google_canonical';

/** Stan z `seo_index_requests` → ostatnie sprawdzenie w Google (brak sprawdzenia — null). */
export function googleOf(row: Row | null | undefined): SeoGoogle | null {
  if (!row || (!row.google_verdict && !row.google_checked_at)) return null;
  return {
    verdict: text(row.google_verdict) || null, state: text(row.google_state) || null,
    lastCrawl: text(row.google_last_crawl) || null, checkedAt: text(row.google_checked_at) || null,
    fetchState: text(row.google_fetch_state) || null, indexingState: text(row.google_indexing_state) || null,
    robotsState: text(row.google_robots_state) || null, canonical: text(row.google_canonical) || null,
  };
}

/** Adresy z map strony ze stanem zgłoszenia i ostatnim sprawdzeniem w Google (klient pracownika albo serwera). */
export async function loadIndexState(client: SupabaseClient, site: SeoSite): Promise<SeoUrl[]> {
  const [items, requests] = await Promise.all([siteUrls(site), client.from('seo_index_requests').select(REQUEST_COLUMNS).eq('site', site.key)]);
  check(requests.error, 'Nie udało się pobrać stanu indeksowania.');
  const rows = new Map(((requests.data || []) as Row[]).map((row) => [text(row.url), row]));
  const names = await employeeNames(client, Array.from(rows.values()).map((row) => row.requested_by));
  return items.map((item) => {
    const row = rows.get(item.url);
    const google = googleOf(row);
    const requestedAt = text(row?.requested_at) || null;
    return {
      url: item.url, path: pathOf(item.url) || item.url, group: item.group, lastmod: item.lastmod,
      status: statusOf(item.lastmod, requestedAt, google), requestedAt,
      requestedByName: row?.requested_by ? names.get(String(row.requested_by).toLowerCase()) || null : null, google,
    };
  });
}

/** GET op=seo[&site] — lista kontrolna SEO i adresy strony marki do zgłoszenia w Google (domyślnie mavinci.pl). */
export async function websiteSeo(ctx: NativeContext, siteKey?: string | null) {
  const { site, sites } = await seoSite(ctx.supabase, siteKey);
  const [listed, access] = await Promise.all([loadIndexState(ctx.supabase, site), googleAccessFor(site, sites)]);
  // Kolejność: pilne (najświeższe zmiany najpierw), potem pozostałe w kolejności map strony.
  const urls = [...listed.filter((item) => URGENT.includes(item.status)).sort((a, b) => time(b.lastmod) - time(a.lastmod)),
    ...listed.filter((item) => !URGENT.includes(item.status))];
  // Jawne zawężenie (bez aliasu warunku) — połączenie z Google albo opis problemu.
  const linked = 'accessToken' in access ? access : null;
  const problem = 'error' in access ? access.error : null;
  const connected = linked !== null;
  const property = linked ? linked.siteUrl : null;
  const via = linked ? linked.via : null;
  const sitemaps = linked ? await googleSitemaps(linked.accessToken, linked.siteUrl) : null;
  const resource = encodeURIComponent(property || `sc-domain:${site.key}`);
  const origin = canonicalOrigin(site, listed);
  const today = warsawDay();
  const google: GoogleState = { connected, problem, property, via };
  return {
    site: site.key,
    sites: sites.map((item) => ({ key: item.key, name: item.name, origin: item.origin, own: item.own })),
    access: { canEdit: websiteAccess(ctx).canEdit },
    google,
    inspectBase: `https://search.google.com/search-console/inspect?resource_id=${resource}&id=`,
    sitemapsConsoleUrl: `https://search.google.com/search-console/sitemaps?resource_id=${resource}`,
    sitemapFiles: site.own
      ? SITEMAP_FILES.map(([file, label]) => ({ url: `${SITE.url}/${file}`, label }))
      : [{ url: `${origin}/sitemap.xml`, label: 'Mapa strony (tę wysyłasz do Google)' }, { url: `${origin}/robots.txt`, label: 'robots.txt' }],
    googleSitemaps: sitemaps,
    canSubmitSitemap: Boolean(linked?.canWrite),
    dailyLimit: DAILY_LIMIT,
    requestedToday: urls.filter((item) => item.requestedAt && warsawDay(item.requestedAt) === today).length,
    urls,
    checks: site.own ? await seoChecks(urls, google) : await externalChecks(site, urls, google, sitemaps, origin),
  };
}

/** Adresy https tej domeny (bez duplikatów, do 200). */
const validUrls = (value: unknown, site: SeoSite) => Array.from(new Set((Array.isArray(value) ? value : []).map(text)
  .filter((url) => url.startsWith('https://') && url.length <= 500 && hostKey(url) === site.key))).slice(0, 200);

/** POST op=seoRequested {site, urls, requested} — oznaczenie adresów jako zgłoszonych w Google (albo cofnięcie). */
export async function websiteSeoRequested(ctx: NativeContext, body: Row) {
  if (!websiteAccess(ctx).canEdit) fail('Oznaczanie zgłoszeń wymaga uprawnienia do edycji strony WWW.', 403);
  const { site } = await seoSite(ctx.supabase, text(body.site));
  const urls = validUrls(body.urls, site);
  if (!urls.length) fail('Wybierz adresy.');
  const requested = body.requested !== false;
  const now = new Date().toISOString();
  const { error } = await ctx.supabase.from('seo_index_requests').upsert(
    urls.map((url) => ({ url, requested_at: requested ? now : null, requested_by: requested ? ctx.employee.id : null })), { onConflict: 'url' });
  check(error, 'Nie udało się zapisać zgłoszenia.');
  // Dziennik harmonogramu (u351): zgłoszenia liczą się do limitu 3 zgłoszeń strony bez efektu; błąd zapisu nie cofa zgłoszenia.
  const { error: logError } = await createSupabaseAdminClient().from('seo_index_events').insert(urls.map((url) => ({
    site: site.key, url, kind: requested ? 'request' : 'request_undo', created_by: ctx.employee.id,
    message: requested ? 'Zgłoszona w Google (Search Console → „Poproś o zindeksowanie”).' : 'Cofnięto oznaczenie zgłoszenia.',
  })));
  if (logError) console.error('[seo-index] dziennik zgłoszeń', logError);
  return websiteSeo(ctx, site.key);
}

const STATE = /^[A-Z0-9_]{1,60}$/;
const state = (value: unknown) => (STATE.test(text(value)) ? text(value) : null);

/**
 * Stan adresów w Google (URL Inspection API; limit Google: 2000 dziennie, 600 na minutę) — po 4 naraz. Wynik: wiersze do
 * zapisania w `seo_index_requests` (bez zmiany zgłoszenia) i opisy problemów.
 */
export async function inspectUrls(access: { accessToken: string; siteUrl: string }, urls: string[]): Promise<{ results: Row[]; problems: Array<{ url: string; message: string }> }> {
  const results: Row[] = [];
  const problems: Array<{ url: string; message: string }> = [];
  for (let index = 0; index < urls.length; index += 4) {
    await Promise.all(urls.slice(index, index + 4).map(async (url) => {
      try {
        const response = await fetch('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', {
          method: 'POST',
          headers: { Authorization: `Bearer ${access.accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ inspectionUrl: url, siteUrl: access.siteUrl, languageCode: 'pl' }),
          cache: 'no-store', signal: AbortSignal.timeout(30_000),
        });
        const payload = await response.json().catch(() => null) as Row | null;
        if (!response.ok) { problems.push({ url, message: text(payload?.error?.message) || `Google odpowiedział błędem ${response.status}.` }); return; }
        const status = (payload?.inspectionResult?.indexStatusResult || {}) as Row;
        const canonical = text(status.googleCanonical);
        results.push({
          url, google_verdict: text(status.verdict) || null, google_state: text(status.coverageState).slice(0, 200) || null,
          google_last_crawl: text(status.lastCrawlTime) || null, google_checked_at: new Date().toISOString(),
          google_fetch_state: state(status.pageFetchState), google_indexing_state: state(status.indexingState),
          google_robots_state: state(status.robotsTxtState), google_canonical: canonical && canonical.length <= 500 ? canonical : null,
        });
      } catch {
        problems.push({ url, message: 'Google nie odpowiedział na czas.' });
      }
    }));
  }
  return { results, problems };
}

/** POST op=seoInspect {site, urls} — stan indeksu w Google (URL Inspection API, do 40 adresów naraz). */
export async function websiteSeoInspect(ctx: NativeContext, body: Row) {
  if (!websiteAccess(ctx).canEdit) fail('Sprawdzanie w Google wymaga uprawnienia do edycji strony WWW.', 403);
  const { site, sites } = await seoSite(ctx.supabase, text(body.site));
  const urls = validUrls(body.urls, site).slice(0, 40);
  if (!urls.length) fail('Wybierz adresy.');
  const access = await googleAccessFor(site, sites);
  if (!('accessToken' in access)) fail(access.error, 409);
  const { results, problems } = await inspectUrls(access, urls);
  if (results.length) {
    const { error } = await ctx.supabase.from('seo_index_requests').upsert(results, { onConflict: 'url' });
    check(error, 'Nie udało się zapisać stanu z Google.');
  }
  if (!results.length && problems.length) fail(`Sprawdzenie w Google nie powiodło się: ${problems[0].message}`, 502);
  return { ...(await websiteSeo(ctx, site.key)), inspectProblem: problems[0]?.message || null };
}

/** POST op=seoSitemapSubmit {site} — wysłanie mapy strony (mavinci.pl — indeks /sitemap.xml) do Google Search Console. */
export async function websiteSeoSitemapSubmit(ctx: NativeContext, body: Row = {}) {
  if (!websiteAccess(ctx).canEdit) fail('Wysłanie mapy strony wymaga uprawnienia do edycji strony WWW.', 403);
  const { site, sites } = await seoSite(ctx.supabase, text(body.site));
  const access = await googleAccessFor(site, sites);
  if (!('accessToken' in access)) fail(access.error, 409);
  if (!access.canWrite) fail('Połączenie Google ma tylko odczyt — w ustawieniach marketingu kliknij „Odśwież dostęp” przy Google i zgódź się na zarządzanie Search Console.', 409);
  const feed = `${canonicalOrigin(site, site.own ? [] : await siteUrls(site))}/sitemap.xml`;
  const response = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(access.siteUrl)}/sitemaps/${encodeURIComponent(feed)}`, {
    method: 'PUT', headers: { Authorization: `Bearer ${access.accessToken}` }, cache: 'no-store', signal: AbortSignal.timeout(30_000),
  }).catch(() => null);
  if (!response?.ok) {
    const payload = response ? await response.json().catch(() => null) as Row | null : null;
    fail(`Google nie przyjął mapy strony: ${text(payload?.error?.message) || 'brak odpowiedzi'}.`, 502);
  }
  return websiteSeo(ctx, site.key);
}

