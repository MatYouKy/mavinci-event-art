import 'server-only';
import { cache } from 'react';
import type { Metadata } from 'next';
import { publicSupabase } from './publicData';
import { REGION_HUBS, regionSlug } from './regions';

/*
 * Które strony ofert w miastach indeksujemy (audyt SEO, u343). 40 miast × 4 oferty to w większości ten sam szablon z inną
 * nazwą miasta — Google traktuje takie strony jak „doorway pages”. Zasada:
 *  - Warmia i Mazury (nasz region, baza w Olsztynie) — wszystkie oferty,
 *  - Pomorskie, Mazowieckie, Kujawsko-pomorskie (wyjazdy) — konferencje i technika sceniczna,
 *  - miasto z własną treścią tej oferty (`seo_city_content`) albo z realizacją w portfolio (`event_city_slug`,
 *    `reference_city_slugs`) — zawsze,
 *  - pozostałe — strona działa i ma linki (`follow`), ale nie trafia do indeksu ani do mapy strony.
 * Po dopisaniu treści albo realizacji z miasta strona sama wraca do indeksu.
 */

export type CityOffer = 'konferencje' | 'technika-sceniczna' | 'kasyno' | 'wieczory-tematyczne';

const HOME_REGION = 'warminsko-mazurskie';
const TRAVEL_REGIONS = new Set(REGION_HUBS.map((hub) => hub.slug).filter((slug) => slug !== HOME_REGION));
const TRAVEL_OFFERS = new Set<CityOffer>(['konferencje', 'technika-sceniczna']);

export const CITY_NOINDEX: NonNullable<Metadata['robots']> = { index: false, follow: true };

/** Klucz miasta z nazwy albo sluga („Gdańsk” i „gdansk” → „gdansk”). */
const cityKey = (value: unknown) => regionSlug(String(value || ''));

export const cityIndexGate = cache(async () => {
  const db = publicSupabase();
  const [places, content, portfolio] = await Promise.all([
    db.from('schema_org_places').select('locality,region').eq('is_global', true).eq('is_active', true),
    db.from('seo_city_content').select('city,page_slug').eq('is_active', true),
    db.from('portfolio_projects').select('event_city_slug,reference_city_slugs').not('slug', 'is', null),
  ]);
  const regions = new Map((places.data || []).map((row) => [cityKey(row.locality), regionSlug(row.region)]));
  const own = new Set((content.data || []).map((row) => `${row.page_slug}:${cityKey(row.city)}`));
  const realized = new Set<string>();
  for (const row of portfolio.data || []) {
    if (row.event_city_slug) realized.add(cityKey(row.event_city_slug));
    for (const slug of (Array.isArray(row.reference_city_slugs) ? row.reference_city_slugs : [])) realized.add(cityKey(slug));
  }
  // Błąd odczytu nie może wyindeksować stron — wtedy wszystko zostaje w indeksie jak dotąd.
  const failed = Boolean(places.error || content.error || portfolio.error);
  return (offer: CityOffer, city: string) => {
    if (failed) return true;
    const key = cityKey(city);
    const region = regions.get(key) || '';
    if (region === HOME_REGION) return true;
    if (own.has(`${offer}:${key}`) || realized.has(key)) return true;
    return TRAVEL_REGIONS.has(region) && TRAVEL_OFFERS.has(offer);
  };
});

export async function cityIndexable(offer: CityOffer, city: string) {
  return (await cityIndexGate())(offer, city);
}
