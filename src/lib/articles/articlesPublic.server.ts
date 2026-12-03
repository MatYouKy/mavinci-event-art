import 'server-only';
import { cache } from 'react';
import { publicSupabase } from '@/lib/SEO/publicData';

/** Opublikowane poradniki (strona, mapa strony) — RLS zwraca tylko status „published”. */
export type PublicArticle = {
  slug: string; title: string; lead: string; body: string; coverUrl: string | null; coverAlt: string; citySlugs: string[];
  publishedAt: string | null; updatedAt: string;
};

const FIELDS = 'slug, title, lead, body, cover_url, cover_alt, city_slugs, published_at, updated_at';
const dto = (row: Record<string, any>): PublicArticle => ({
  slug: String(row.slug), title: String(row.title), lead: String(row.lead || ''), body: String(row.body || ''),
  coverUrl: row.cover_url || null, coverAlt: String(row.cover_alt || ''),
  citySlugs: Array.isArray(row.city_slugs) ? row.city_slugs.map(String) : [], publishedAt: row.published_at || null, updatedAt: String(row.updated_at),
});

export const getPublishedArticles = cache(async (): Promise<PublicArticle[]> => {
  const { data, error } = await publicSupabase().from('site_articles').select(FIELDS).eq('status', 'published')
    .order('published_at', { ascending: false }).limit(200);
  if (error) return [];
  return (data || []).map(dto);
});

export const getPublishedArticle = cache(async (slug: string): Promise<PublicArticle | null> => {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null;
  const { data } = await publicSupabase().from('site_articles').select(FIELDS).eq('status', 'published').eq('slug', slug).maybeSingle();
  return data ? dto(data) : null;
});
