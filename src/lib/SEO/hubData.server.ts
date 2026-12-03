import 'server-only';
import { cache } from 'react';
import { publicSupabase } from './publicData';
import { regionSlug } from './regions';

/*
 * Dane hubów obszaru działania: miasta z `schema_org_places` (jak strony ofert w miastach) i realizacje z portfolio
 * przypisane do miasta wydarzenia (`event_city_slug`) albo jako przykład dla miasta (`reference_city_slugs`).
 */

export type HubCity = { slug: string; name: string; region: string };
export type HubProject = { slug: string; title: string; location: string; citySlug: string | null; date: string | null };

const RESERVED = new Set(['lokalizacje', 'zasady', 'motywy']);

export const getHubCities = cache(async (): Promise<HubCity[]> => {
  const { data, error } = await publicSupabase().from('schema_org_places').select('locality,name,region,display_order')
    .eq('is_global', true).eq('is_active', true).order('display_order').order('name');
  if (error) throw new Error('Nie udało się pobrać obszaru działania.');
  return (data || [])
    .filter((city) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(city.locality || '') && !RESERVED.has(city.locality))
    .map((city) => ({ slug: String(city.locality), name: String(city.name || city.locality), region: regionSlug(city.region) }));
});

export const getHubProjects = cache(async (citySlugs: string[]): Promise<HubProject[]> => {
  if (!citySlugs.length) return [];
  const list = `{${citySlugs.join(',')}}`;
  const { data, error } = await publicSupabase().from('portfolio_projects')
    .select('slug,title,location,event_city_slug,reference_city_slugs,event_date,date')
    .or(`event_city_slug.in.(${citySlugs.join(',')}),reference_city_slugs.ov.${list}`)
    .not('slug', 'is', null)
    .order('event_date', { ascending: false, nullsFirst: false }).limit(12);
  if (error) return [];
  return (data || []).filter((row) => row.slug && row.title).map((row) => ({
    slug: String(row.slug), title: String(row.title), location: String(row.location || ''),
    citySlug: row.event_city_slug ? String(row.event_city_slug) : null, date: row.event_date || row.date || null,
  }));
});
