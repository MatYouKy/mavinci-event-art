import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import PageLayout from '@/components/Layout/PageLayout';
import { ServerBreadcrumb } from '@/components/Layout/ServerBreadcrumb';
import { getPublishedArticle, getPublishedArticles } from '@/lib/articles/articlesPublic.server';
import { articleReadingMinutes, renderArticleMarkdown } from '@/lib/articles/articlesShared';
import { getHubCities } from '@/lib/SEO/hubData.server';
import { regionHub } from '@/lib/SEO/regions';
import { ORGANIZATION_ID, SITE, WEBSITE_ID } from '@/lib/SEO/site';

export const dynamic = 'force-dynamic';

type Params = { params: { slug: string } };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const article = await getPublishedArticle(params.slug);
  if (!article) return { title: 'Nie znaleziono poradnika | MAVINCI', robots: { index: false, follow: true } };
  const url = `${SITE.url}/poradniki/${article.slug}`;
  const title = `${article.title} | MAVINCI`;
  return {
    title: { absolute: title }, description: article.lead, alternates: { canonical: url }, robots: { index: true, follow: true },
    openGraph: { type: 'article', title, description: article.lead, url, locale: 'pl_PL', siteName: SITE.name,
      publishedTime: article.publishedAt || undefined, modifiedTime: article.updatedAt,
      ...(article.coverUrl ? { images: [{ url: article.coverUrl, width: 1200, height: 630, alt: article.coverAlt || article.title }] } : {}) },
    twitter: { card: 'summary_large_image', title, description: article.lead, ...(article.coverUrl ? { images: [article.coverUrl] } : {}) },
  };
}

export default async function ArticlePage({ params }: Params) {
  const article = await getPublishedArticle(params.slug);
  if (!article) notFound();
  const [cities, others] = await Promise.all([getHubCities(), getPublishedArticles()]);
  const related = cities.filter((city) => article.citySlugs.includes(city.slug));
  const hubs = Array.from(new Set(related.map((city) => city.region))).map(regionHub).filter((hub): hub is NonNullable<typeof hub> => Boolean(hub));
  const more = others.filter((item) => item.slug !== article.slug).slice(0, 3);
  const url = `${SITE.url}/poradniki/${article.slug}`;
  const pageSlug = `poradniki/${article.slug}`;
  const schema = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'Article', '@id': `${url}#article`, headline: article.title, description: article.lead, url, inLanguage: 'pl-PL',
      mainEntityOfPage: { '@id': `${url}#webpage` }, author: { '@id': ORGANIZATION_ID }, publisher: { '@id': ORGANIZATION_ID },
      datePublished: article.publishedAt || article.updatedAt, dateModified: article.updatedAt,
      ...(article.coverUrl ? { image: [article.coverUrl] } : {}),
      ...(related.length ? { about: related.map((city) => ({ '@type': 'City', name: city.name })) } : {}) },
    { '@type': 'WebPage', '@id': `${url}#webpage`, url, name: article.title, isPartOf: { '@id': WEBSITE_ID } },
  ] };
  return <PageLayout pageSlug={pageSlug} customSchema={schema} breadcrumbLabels={{ [article.slug]: article.title }}>
    <main className="min-h-screen bg-[#190f1b] px-5 pb-20 pt-28 text-[#e5e4e2] sm:px-6 md:pt-36"><article className="mx-auto max-w-3xl">
      <ServerBreadcrumb pageSlug={pageSlug} labels={{ [article.slug]: article.title }} />
      <p className="mt-8 text-xs uppercase tracking-widest text-[#d3bb73]">
        {article.publishedAt ? new Date(article.publishedAt).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' }) : ''} · {articleReadingMinutes(article.body)} min czytania
      </p>
      <h1 className="mt-3 text-3xl font-light leading-tight text-white sm:text-4xl">{article.title}</h1>
      <p className="mt-5 text-lg leading-8 text-white/80">{article.lead}</p>
      {article.coverUrl && <img src={article.coverUrl} alt={article.coverAlt || article.title} width={1200} height={630} decoding="async" className="mt-8 aspect-[1.91/1] w-full rounded-2xl object-cover" />}
      <div className="article-body mt-8 space-y-5 leading-8 text-white/80 [&_a]:text-[#d3bb73] [&_a]:underline [&_h2]:pt-4 [&_h2]:text-2xl [&_h2]:font-light [&_h2]:text-white [&_h3]:text-xl [&_h3]:font-light [&_h3]:text-white [&_li]:ml-5 [&_ol]:list-decimal [&_ol]:space-y-2 [&_strong]:text-white [&_ul]:list-disc [&_ul]:space-y-2"
        dangerouslySetInnerHTML={{ __html: renderArticleMarkdown(article.body) }} />
      {related.length > 0 && <aside className="mt-12 rounded-2xl border border-[#d3bb73]/15 bg-white/[0.03] p-5" aria-labelledby="article-cities">
        <h2 id="article-cities" className="text-lg font-light uppercase">Organizujesz wydarzenie w tych miastach?</h2>
        <nav aria-label="Oferta w miastach" className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
          {related.map((city) => <Link key={city.slug} href={`/oferta/konferencje/${city.slug}`} prefetch={false} className="text-[#d3bb73] underline underline-offset-4">Konferencje — {city.name}</Link>)}
          {hubs.map((hub) => <Link key={hub.slug} href={`/obszar-dzialania/${hub.slug}`} prefetch={false} className="text-[#d3bb73] underline underline-offset-4">Eventy {hub.locative}</Link>)}
        </nav>
      </aside>}
      {more.length > 0 && <section className="mt-12" aria-labelledby="article-more">
        <h2 id="article-more" className="text-lg font-light uppercase">Inne poradniki</h2>
        <ul className="mt-3 space-y-2">{more.map((item) => <li key={item.slug}><Link href={`/poradniki/${item.slug}`} prefetch={false} className="text-[#d3bb73] underline underline-offset-4">{item.title}</Link></li>)}</ul>
      </section>}
      <div className="mt-12 flex flex-wrap gap-x-7 gap-y-2">
        <Link href="/poradniki" className="inline-flex min-h-11 items-center text-[#d3bb73] underline underline-offset-4">Wszystkie poradniki</Link>
        <Link href="/#kontakt" className="inline-flex min-h-11 items-center text-[#d3bb73] underline underline-offset-4">Zapytaj o termin</Link>
      </div>
    </article></main>
  </PageLayout>;
}
