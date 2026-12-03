import type { Metadata } from 'next';
import Link from 'next/link';
import PageLayout from '@/components/Layout/PageLayout';
import { ServerBreadcrumb } from '@/components/Layout/ServerBreadcrumb';
import { getPublishedArticles } from '@/lib/articles/articlesPublic.server';
import { articleReadingMinutes } from '@/lib/articles/articlesShared';
import { ORGANIZATION_ID, SITE, WEBSITE_ID } from '@/lib/SEO/site';

export const dynamic = 'force-dynamic';

const TITLE = 'Poradniki dla organizatorów eventów i konferencji | MAVINCI';
const DESCRIPTION = 'Praktyczne poradniki MAVINCI: jak przygotować konferencję, event firmowy i technikę sceniczną — nagłośnienie, ekrany LED, światło i streaming.';
const URL = `${SITE.url}/poradniki`;

export const metadata: Metadata = {
  title: { absolute: TITLE }, description: DESCRIPTION, alternates: { canonical: URL },
  robots: { index: true, follow: true }, openGraph: { type: 'website', title: TITLE, description: DESCRIPTION, url: URL, locale: 'pl_PL' },
};

const date = (value: string | null) => (value ? new Date(value).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' }) : '');

export default async function ArticlesPage() {
  const articles = await getPublishedArticles();
  const schema = { '@context': 'https://schema.org', '@type': 'CollectionPage', '@id': `${URL}#webpage`, url: URL, name: 'Poradniki MAVINCI',
    description: DESCRIPTION, inLanguage: 'pl-PL', isPartOf: { '@id': WEBSITE_ID }, publisher: { '@id': ORGANIZATION_ID },
    mainEntity: { '@type': 'ItemList', itemListElement: articles.map((article, index) => ({
      '@type': 'ListItem', position: index + 1, name: article.title, url: `${URL}/${article.slug}` })) } };
  return <PageLayout pageSlug="poradniki" customSchema={schema}>
    <main className="min-h-screen bg-[#190f1b] px-5 pb-20 pt-28 text-[#e5e4e2] sm:px-6 md:pt-36"><div className="mx-auto max-w-7xl">
      <ServerBreadcrumb pageSlug="poradniki" />
      <h1 className="mt-8 max-w-4xl text-3xl font-light uppercase leading-tight sm:text-4xl">Poradniki <span className="text-[#d3bb73]">dla organizatorów</span></h1>
      <p className="mt-6 max-w-3xl leading-7 text-white/80">Jak przygotować konferencję, event firmowy albo wieczór tematyczny — od wyboru sali, przez nagłośnienie i ekrany, po transmisję online. Piszemy z doświadczenia naszej ekipy technicznej z Olsztyna.</p>
      {articles.length === 0 ? <p className="mt-10 text-white/60">Pierwsze poradniki pojawią się wkrótce.</p> : <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {articles.map((article) => <Link key={article.slug} href={`/poradniki/${article.slug}`} prefetch={false}
          className="group overflow-hidden rounded-2xl border border-[#d3bb73]/15 bg-white/[0.03] transition-colors hover:border-[#d3bb73]/50">
          {article.coverUrl && <img src={article.coverUrl} alt={article.coverAlt || article.title} width={1200} height={630} loading="lazy" decoding="async" className="aspect-[1.91/1] w-full object-cover" />}
          <span className="block p-5">
            <span className="block text-xs uppercase tracking-widest text-[#d3bb73]">{date(article.publishedAt)} · {articleReadingMinutes(article.body)} min czytania</span>
            <span className="mt-2 block text-lg font-light text-white group-hover:text-[#d3bb73]">{article.title}</span>
            <span className="mt-2 block text-sm leading-6 text-white/65">{article.lead}</span>
          </span>
        </Link>)}
      </div>}
      <div className="mt-12 flex flex-wrap gap-x-7 gap-y-2">
        <Link href="/oferta" className="inline-flex min-h-11 items-center text-[#d3bb73] underline underline-offset-4">Poznaj ofertę</Link>
        <Link href="/obszar-dzialania" className="inline-flex min-h-11 items-center text-[#d3bb73] underline underline-offset-4">Obszar działania</Link>
        <Link href="/#kontakt" className="inline-flex min-h-11 items-center text-[#d3bb73] underline underline-offset-4">Zapytaj o termin</Link>
      </div>
    </div></main>
  </PageLayout>;
}
