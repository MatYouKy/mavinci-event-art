import { pathLabel } from './breadcrumbs';
import { REGION_HUBS } from './regions';

/*
 * Kolejność zgłaszania stron w Google (SEO i indeksowanie → harmonogram zgłoszeń, u349). Google przyjmuje ok. 10 próśb
 * o zindeksowanie dziennie, więc najpierw strony, które przyniosą najwięcej ruchu i zapytań:
 *  1. strona główna, agencja eventowa i oferty w Olsztynie (baza — najmocniejszy rynek lokalny),
 *  2. główne strony ofert, Warmia i Mazury (hub i miasta regionu), oferta dla agencji i hoteli,
 *  3. duże rynki i ośrodki konferencyjne w regionach wyjazdowych (Warszawa, Trójmiasto, Mikołajki, Jachranka…),
 *  4. poradniki, realizacje, pozostałe podstrony.
 * Do tego popyt z Search Console (wyświetlenia, kliknięcia, pozycja 4–20 — blisko 1. strony) i stan strony (nieznana Google,
 * nowa, zmieniona). Wagi rynków to ocena biznesowa, nie dane — zmieniaj je tutaj.
 * Strony innych marek (eventrulers.pl, nastrojowo-event.pl… — `generic`): strona główna, główne sekcje, usługi, atrakcje,
 * artykuły, realizacje, produkty, na końcu strony prawne i koszyk.
 */

/** Popyt z Search Console (28 dni): wyświetlenia, kliknięcia, średnia pozycja. Klucz — ścieżka strony. */
export type PageDemand = { i: number; c: number; p: number };
/** requeue — zgłoszona ponad 2 tygodnie temu, a Google wciąż jej nie zindeksował. */
export type PriorityStatus = 'new' | 'changed' | 'stale' | 'problem' | 'unknown' | 'requeue';
export type PagePriority = { score: number; label: string; reason: string };
export type PriorityContext = {
  /** Slug miasta → slug województwa (`schema_org_places`). */
  cityRegion: ReadonlyMap<string, string>;
  demand: Readonly<Record<string, PageDemand>>;
  /** Tytuły poradników i realizacji według ścieżki (zamiast nazwy z adresu). */
  titles?: ReadonlyMap<string, string>;
  /** Strona innej marki niż mavinci.pl — kolejność ogólna (bez miast i ofert MAVINCI). */
  generic?: boolean;
};

export const HOME_REGION = 'warminsko-mazurskie';
const HOME_CITY = 'olsztyn';
const TRAVEL_REGIONS = new Set(REGION_HUBS.map((hub) => hub.slug).filter((slug) => slug !== HOME_REGION));

/** Strony stałe: [waga, dlaczego ważna]. */
const PAGES: Record<string, [number, string]> = {
  '/': [100, 'najwięcej wejść i linków'],
  '/agencja-eventowa': [92, 'główna fraza „agencja eventowa”'],
  [`/obszar-dzialania/${HOME_REGION}`]: [88, 'Warmia i Mazury — nasz region'],
  '/oferta': [84, 'przegląd oferty'],
  '/dla-agencji-i-hoteli': [82, 'oferta dla agencji i hoteli'],
  '/obszar-dzialania': [76, 'obszar działania'],
  '/o-nas': [66, 'wiarygodność firmy'],
  '/portfolio': [66, 'realizacje'],
  '/poradniki': [62, 'poradniki'],
  '/uslugi': [58, 'katalog usług'],
  '/zespol': [50, 'zespół'],
};

/** Główne strony ofert (`/oferta/<oferta>`). */
const OFFER_MAIN: Record<string, number> = {
  konferencje: 90, 'technika-sceniczna': 89, integracje: 84, 'dj-eventowy': 80, kasyno: 78, 'wieczory-tematyczne': 78,
  streaming: 76, 'quizy-teleturnieje': 76, 'symulatory-vr': 72,
};

/** Oferty w miastach: [waga oferty, nazwa]. */
const CITY_OFFERS: Record<string, [number, string]> = {
  'agencja-eventowa': [35, 'Agencja eventowa'],
  'oferta/konferencje': [30, 'Konferencje'],
  'oferta/technika-sceniczna': [28, 'Technika sceniczna'],
  'oferta/wieczory-tematyczne': [20, 'Wieczory tematyczne'],
  'oferta/kasyno': [18, 'Kasyno'],
  'oferta/quizy-teleturnieje': [16, 'Quizy i teleturnieje'],
};
const NOT_CITY = new Set(['lokalizacje', 'zasady', 'motywy']);

/** Rynek eventowy miasta: Olsztyn (baza), duże miasta i ośrodki konferencyjne (hotele z salami). Pozostałe — wg regionu. */
const MARKET: Record<string, number> = {
  olsztyn: 30, warszawa: 16, gdansk: 14, mikolajki: 14, sopot: 12, gdynia: 11, ostroda: 10, elblag: 10, bydgoszcz: 10, torun: 10,
  ilawa: 9, gizycko: 9, mragowo: 8, jachranka: 8, serock: 8, ryn: 7, poznan: 7, wroclaw: 7, krakow: 7, lodz: 6, plock: 6,
  bialystok: 6, szczecin: 6, elk: 6,
};

const STATUS_POINTS: Record<PriorityStatus, number> = { problem: 12, new: 10, changed: 8, stale: 6, unknown: 0, requeue: -10 };
const STATUS_NOTE: Record<PriorityStatus, string> = {
  problem: 'nie ma jej w Google',
  new: 'nowa lub zmieniona',
  changed: 'zmieniona po zgłoszeniu',
  stale: 'zmieniona po pobraniu przez Google',
  unknown: 'nigdy niezgłaszana',
  requeue: 'zgłoszona ponad 2 tygodnie temu — wciąż poza indeksem',
};

/** 1 wyświetlenie, 2 wyświetlenia, 5 wyświetleń. */
export function plural(count: number, one: string, few: string, many: string) {
  const tens = count % 100;
  const units = count % 10;
  if (count === 1) return one;
  return units >= 2 && units <= 4 && (tens < 12 || tens > 14) ? few : many;
}

/** „jak-zorganizowac-konferencje” → „Jak zorganizowac konferencje”. */
const sentence = (slug: string) => {
  const words = decodeURIComponentSafe(slug).replace(/[-_]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : slug;
};

function decodeURIComponentSafe(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Waga strony i powód — bez popytu i stanu. */
function base(path: string, context: PriorityContext): { score: number; label: string; why: string } {
  const fixed = PAGES[path];
  const parts = path.split('/').filter(Boolean);
  if (fixed) return { score: fixed[0], label: path === '/' ? 'Strona główna' : parts.map((part) => pathLabel(part)).join(' › '), why: fixed[1] };

  const cityOffer = parts.length === 2 && parts[0] === 'agencja-eventowa' ? CITY_OFFERS['agencja-eventowa']
    : parts.length === 3 && parts[0] === 'oferta' && !NOT_CITY.has(parts[2]) ? CITY_OFFERS[`oferta/${parts[1]}`] : undefined;
  if (cityOffer) {
    const city = parts[parts.length - 1];
    const region = context.cityRegion.get(city) || '';
    const home = region === HOME_REGION;
    const travel = TRAVEL_REGIONS.has(region);
    const market = MARKET[city] ?? (home ? 5 : travel ? 3 : 2);
    const why = city === HOME_CITY ? 'Olsztyn — nasza baza'
      : home ? 'Warmia i Mazury — nasz region'
        : market >= 10 ? (travel ? 'duży rynek eventowy w regionie wyjazdowym' : 'duży rynek eventowy')
          : travel ? 'region wyjazdowy' : 'oferta w mieście';
    return { score: Math.min(95, 20 + cityOffer[0] + (home ? 10 : travel ? 4 : 0) + market), label: `${cityOffer[1]} — ${pathLabel(city)}`, why };
  }

  if (parts.length === 2 && parts[0] === 'oferta' && OFFER_MAIN[parts[1]] !== undefined) {
    return { score: OFFER_MAIN[parts[1]], label: `Oferta › ${pathLabel(parts[1])}`, why: 'główna strona oferty' };
  }
  if (parts.length === 2 && parts[0] === 'obszar-dzialania') {
    return { score: 74, label: `Obszar działania › ${pathLabel(parts[1])}`, why: TRAVEL_REGIONS.has(parts[1]) ? 'region wyjazdowy' : 'region' };
  }
  if (parts.length === 3 && parts[0] === 'oferta' && parts[2] === 'lokalizacje') {
    return { score: 56, label: `${pathLabel(parts[1])} › lokalizacje`, why: 'lista miast oferty' };
  }
  if (parts[0] === 'oferta' && parts[2] === 'motywy') {
    return { score: 54, label: parts.map((part) => pathLabel(part)).join(' › '), why: 'motywy wieczorów' };
  }
  if (parts[0] === 'oferta' && parts[1] === 'kasyno' && parts[2] === 'zasady') {
    return { score: parts.length === 3 ? 44 : 40, label: parts.length === 3 ? 'Kasyno › zasady gier' : `Zasady: ${sentence(parts[parts.length - 1])}`, why: 'zasady gier' };
  }
  const title = context.titles?.get(path);
  if (parts.length === 2 && parts[0] === 'poradniki') return { score: 70, label: `Poradnik: ${title || sentence(parts[1])}`, why: 'poradnik — ruch z pytań w Google' };
  if (parts.length === 2 && parts[0] === 'portfolio') return { score: 60, label: `Realizacja: ${title || sentence(parts[1])}`, why: 'realizacja — dowód doświadczenia' };
  if (parts.length === 2 && parts[0] === 'uslugi') return { score: 52, label: `Usługa: ${sentence(parts[1])}`, why: 'usługa' };
  return { score: 50, label: parts.map((part) => pathLabel(part)).join(' › ') || path, why: 'podstrona' };
}

const INFO_PAGES = /^(polityka|regulamin|koszyk|zamowienie|checkout|logowanie|konto|rodo|cookies)/;
const ABOUT_PAGES = new Set(['o-nas', 'o-mnie', 'portfolio', 'realizacje', 'galeria', 'blog', 'poradniki']);
const SERVICE_SECTIONS = new Set(['uslugi', 'oferta', 'wesela', 'eventy']);

/** Strona innej marki: waga według rodzaju podstrony (strona główna, sekcje oferty, usługi, atrakcje, realizacje, produkty). */
function genericBase(path: string, context: PriorityContext): { score: number; label: string; why: string } {
  const parts = path.split('/').filter(Boolean);
  if (!parts.length) return { score: 100, label: 'Strona główna', why: 'najwięcej wejść i linków' };
  const [first] = parts;
  const last = parts[parts.length - 1];
  const label = context.titles?.get(path)
    || (parts.length === 1 ? pathLabel(first) : `${pathLabel(first)}: ${pathLabel(last, sentence)}`);
  if (INFO_PAGES.test(first)) return { score: 20, label, why: 'strona informacyjna' };
  if (first === 'kontakt') return { score: 45, label, why: 'kontakt' };
  if (parts.length === 1) return ABOUT_PAGES.has(first) ? { score: 62, label, why: 'strona o marce' } : { score: 85, label, why: 'główna sekcja oferty' };
  if (SERVICE_SECTIONS.has(first)) return { score: parts.length === 2 ? 78 : 62, label, why: 'usługa' };
  if (first === 'atrakcje') return { score: 68, label, why: 'atrakcja' };
  if (['blog', 'poradniki', 'artykuly'].includes(first)) return { score: 64, label, why: 'artykuł — ruch z pytań w Google' };
  if (['portfolio', 'realizacje', 'galeria'].includes(first)) return { score: 52, label, why: 'realizacja' };
  if (['wypozyczalnia', 'sklep', 'produkty', 'produkt'].includes(first)) return { score: 46, label, why: 'produkt' };
  return { score: parts.length === 2 ? 60 : 50, label, why: 'podstrona' };
}

/** Popyt z Search Console: wyświetlenia (log), kliknięcia, pozycja 4–20 (blisko 1. strony). */
function demandOf(demand: PageDemand | undefined): { points: number; note: string } {
  if (!demand || demand.i <= 0) return { points: 0, note: '' };
  const near = demand.i >= 20 && demand.p >= 4 && demand.p <= 20;
  const points = Math.min(15, Math.round(5 * Math.log10(1 + demand.i))) + Math.min(5, Math.round(demand.c)) + (near ? 4 : 0);
  const impressions = Math.round(demand.i);
  const note = `${impressions} ${plural(impressions, 'wyświetlenie', 'wyświetlenia', 'wyświetleń')} w Google, śr. poz. ${Math.round(demand.p)}`;
  return { points, note: near ? `${note} — blisko 1. strony` : note };
}

/** Znaczenie strony dla ruchu: waga strony + popyt z Search Console + stan (nieznana Google, nowa, zmieniona). */
export function pagePriority(path: string, status: PriorityStatus, context: PriorityContext, googleState?: string | null): PagePriority {
  const page = context.generic ? genericBase(path, context) : base(path, context);
  const demand = demandOf(context.demand[path]);
  const statusNote = status === 'problem' && googleState ? `Google: ${googleState}` : STATUS_NOTE[status];
  return {
    score: Math.max(0, Math.round(page.score + demand.points + STATUS_POINTS[status])),
    label: page.label,
    reason: [page.why, statusNote, demand.note].filter(Boolean).join(' · '),
  };
}
