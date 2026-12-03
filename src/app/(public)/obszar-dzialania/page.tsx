import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowUpRight, MapPin } from 'lucide-react';
import PageLayout from '@/components/Layout/PageLayout';
import { ServerBreadcrumb } from '@/components/Layout/ServerBreadcrumb';
import { getHubCities } from '@/lib/SEO/hubData.server';
import { REGION_HUBS, REGION_SERVICES } from '@/lib/SEO/regions';
import { ORGANIZATION_ID, SITE, WEBSITE_ID } from '@/lib/SEO/site';

export const dynamic = 'force-dynamic';

const TITLE = 'Obszar działania – eventy i technika w całej Polsce | MAVINCI';
const DESCRIPTION = 'MAVINCI z Olsztyna: Warmia i Mazury, Pomorze, Mazowsze, Kujawy i cała Polska. Eventy firmowe, integracje, konferencje, Meyer Sound, ekrany LED i streaming.';
const URL = `${SITE.url}/obszar-dzialania`;

export const metadata: Metadata = {
  title: { absolute: TITLE }, description: DESCRIPTION, alternates: { canonical: URL },
  robots: { index: true, follow: true }, openGraph: { type: 'website', title: TITLE, description: DESCRIPTION, url: URL, locale: 'pl_PL' },
};

export default async function AreaPage() {
  const cities = await getHubCities();
  const hubSlugs = new Set(REGION_HUBS.map((hub) => hub.slug));
  const others = cities.filter((city) => !hubSlugs.has(city.region)).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  const schema = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'CollectionPage', '@id': `${URL}#webpage`, url: URL, name: 'Obszar działania MAVINCI', description: DESCRIPTION,
      inLanguage: 'pl-PL', isPartOf: { '@id': WEBSITE_ID }, about: { '@id': ORGANIZATION_ID },
      mainEntity: { '@type': 'ItemList', itemListElement: REGION_HUBS.map((hub, index) => ({
        '@type': 'ListItem', position: index + 1, name: hub.name, url: `${URL}/${hub.slug}` })) } },
    { '@type': 'OfferCatalog', '@id': `${URL}#offers`, name: 'Oferta MAVINCI w całej Polsce', url: URL,
      itemListElement: REGION_SERVICES.map((service) => ({ '@type': 'Offer', offeredBy: { '@id': ORGANIZATION_ID },
        itemOffered: { '@type': 'Service', name: service.label, description: service.text, url: `${SITE.url}${service.path}` } })) },
  ] };
  return <PageLayout pageSlug="obszar-dzialania" customSchema={schema}>
    <main className="min-h-screen bg-[#190f1b] px-5 pb-20 pt-28 text-[#e5e4e2] sm:px-6 md:pt-36"><div className="mx-auto max-w-7xl">
      <ServerBreadcrumb pageSlug="obszar-dzialania" />
      <h1 className="mt-8 max-w-4xl text-3xl font-light uppercase leading-tight sm:text-4xl">Obszar działania — <span className="text-[#d3bb73]">Olsztyn i cała Polska</span></h1>
      <p className="mt-6 max-w-3xl leading-7 text-white/80">
        Jesteśmy z Olsztyna — tu mamy biuro i magazyn (ul. Towarowa 20B) i tu działamy na co dzień. Z własnym sprzętem i ekipą wyjeżdżamy też na
        Pomorze, Mazowsze, Kujawy i do innych regionów Polski: organizujemy eventy firmowe, integracje, teleturnieje i wieczory tematyczne
        oraz zapewniamy technikę konferencji, gal i koncertów — nagłośnienie Meyer Sound LINA, ekrany LED, oświetlenie i streaming.
      </p>
      <p className="mt-4 max-w-3xl text-sm leading-7 text-white/60">
        Nie mamy oddziałów w innych miastach — przyjeżdżamy z Olsztyna. Koszt transportu sprzętu i ekipy (a przy wydarzeniach wielodniowych także noclegi) podajemy osobno w ofercie, przed potwierdzeniem rezerwacji.
      </p>
      <div className="mt-10 grid gap-4 md:grid-cols-2">
        {REGION_HUBS.map((hub) => {
          const regionCities = cities.filter((city) => city.region === hub.slug);
          return <Link key={hub.slug} href={`/obszar-dzialania/${hub.slug}`} prefetch={false}
            className="group rounded-2xl border border-[#d3bb73]/15 bg-white/[0.03] p-6 transition-colors hover:border-[#d3bb73]/50">
            <span className="flex items-center gap-2 text-xs uppercase tracking-widest text-[#d3bb73]"><MapPin size={14} aria-hidden="true" />Województwo {hub.name.toLowerCase()}</span>
            <span className="mt-3 block text-xl font-light text-white group-hover:text-[#d3bb73]">{hub.heading}</span>
            <span className="mt-3 block text-sm leading-6 text-white/60">{regionCities.map((city) => city.name).join(' · ')}</span>
          </Link>;
        })}
      </div>
      <section className="mt-12" aria-labelledby="area-services">
        <h2 id="area-services" className="text-xl font-light uppercase">Co robimy w każdym regionie</h2>
        <nav aria-label="Oferta MAVINCI" className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {REGION_SERVICES.map((service) => <Link key={service.key} href={service.path} prefetch={false}
            className="group flex flex-col rounded-xl border border-[#d3bb73]/15 bg-white/[0.03] p-4 transition-colors hover:border-[#d3bb73]/50">
            <span className="flex items-start justify-between gap-3 text-white group-hover:text-[#d3bb73]">{service.label}
              <ArrowUpRight size={16} className="mt-1 shrink-0 text-[#d3bb73]" aria-hidden="true" /></span>
            <span className="mt-2 text-sm leading-6 text-white/60">{service.text}</span>
          </Link>)}
        </nav>
      </section>
      {others.length > 0 && <section className="mt-12" aria-labelledby="other-cities">
        <h2 id="other-cities" className="text-xl font-light uppercase">Inne miasta w Polsce</h2>
        <p className="mt-3 max-w-3xl text-sm leading-7 text-white/60">Realizujemy też wydarzenia w innych województwach — zapytaj o termin i warunki dojazdu.</p>
        <nav aria-label="Obsługa konferencji w innych miastach" className="mt-4 flex flex-wrap gap-x-5 gap-y-2">
          {others.map((city) => <Link key={city.slug} href={`/oferta/konferencje/${city.slug}`} prefetch={false} className="text-[#d3bb73] underline underline-offset-4">{city.name}</Link>)}
        </nav>
      </section>}
      <div className="mt-12 flex flex-wrap gap-x-7 gap-y-2">
        <Link href="/oferta" className="inline-flex min-h-11 items-center text-[#d3bb73] underline underline-offset-4">Poznaj pełną ofertę</Link>
        <Link href="/#kontakt" className="inline-flex min-h-11 items-center text-[#d3bb73] underline underline-offset-4">Zapytaj o termin</Link>
      </div>
    </div></main>
  </PageLayout>;
}
