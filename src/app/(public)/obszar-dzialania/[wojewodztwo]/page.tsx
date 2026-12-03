import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowUpRight, MapPin, Plus } from 'lucide-react';
import PageLayout from '@/components/Layout/PageLayout';
import { ServerBreadcrumb } from '@/components/Layout/ServerBreadcrumb';
import { getHubCities, getHubProjects } from '@/lib/SEO/hubData.server';
import { cityIndexGate, type CityOffer } from '@/lib/SEO/cityIndexing.server';
import { CITY_OFFERS, REGION_HUBS, cityList, hubServices, regionHub } from '@/lib/SEO/regions';
import { ORGANIZATION_ID, SITE, WEBSITE_ID } from '@/lib/SEO/site';

export const dynamic = 'force-dynamic';

type Params = { params: { wojewodztwo: string } };

const STEPS = [
  { title: 'Zakres i program', text: 'Ustalamy cel wydarzenia, program, liczbę gości i salę. Na tej podstawie dobieramy sprzęt i ekipę.' },
  { title: 'Oferta z dojazdem', text: 'W ofercie widzisz osobno technikę, realizatorów i koszt transportu z Olsztyna (przy wydarzeniach wielodniowych także noclegi ekipy).' },
  { title: 'Ustalenia z obiektem', text: 'Godziny wjazdu, rozładunek, zasilanie, czas na montaż i próbę uzgadniamy z obiektem przed wydarzeniem.' },
  { title: 'Realizacja', text: 'Przyjeżdżamy z własnym sprzętem, montujemy go, prowadzimy realizację zgodnie z programem i zabieramy sprzęt po wydarzeniu.' },
];

export function generateMetadata({ params }: Params): Metadata {
  const hub = regionHub(params.wojewodztwo);
  if (!hub) return {};
  const url = `${SITE.url}/obszar-dzialania/${hub.slug}`;
  return {
    title: { absolute: hub.metaTitle }, description: hub.metaDescription, alternates: { canonical: url },
    robots: { index: true, follow: true },
    openGraph: { type: 'website', title: hub.metaTitle, description: hub.metaDescription, url, locale: 'pl_PL' },
  };
}

export default async function RegionHubPage({ params }: Params) {
  const hub = regionHub(params.wojewodztwo);
  if (!hub) notFound();
  const allCities = await getHubCities();
  const cities = allCities.filter((city) => city.region === hub.slug);
  const [projects, indexable] = await Promise.all([getHubProjects(cities.map((city) => city.slug)), cityIndexGate()]);
  const names = new Map(allCities.map((city) => [city.slug, city.name]));
  const intro = hub.intro.map((text) => text.replace('{{cities}}', cityList(cities.slice(0, 6).map((city) => city.name)) || 'miasta regionu'));
  const services = hubServices(hub);
  const pageSlug = `obszar-dzialania/${hub.slug}`;
  const url = `${SITE.url}/${pageSlug}`;
  const schema = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'WebPage', '@id': `${url}#webpage`, url, name: hub.heading, description: hub.metaDescription, inLanguage: 'pl-PL',
      isPartOf: { '@id': WEBSITE_ID }, about: { '@id': `${url}#service` } },
    { '@type': 'Service', '@id': `${url}#service`, name: `Eventy, konferencje i technika eventowa ${hub.locative}`, url,
      serviceType: services.map((service) => service.label),
      provider: { '@id': ORGANIZATION_ID },
      hasOfferCatalog: { '@type': 'OfferCatalog', name: `Oferta MAVINCI ${hub.locative}`,
        itemListElement: services.map((service) => ({ '@type': 'Offer',
          itemOffered: { '@type': 'Service', name: service.label, description: service.text, url: `${SITE.url}${service.path}` } })) },
      areaServed: [{ '@type': 'AdministrativeArea', name: hub.areaName },
        ...cities.map((city) => ({ '@type': 'City', name: city.name }))] },
    { '@type': 'FAQPage', '@id': `${url}#faq`, mainEntity: hub.faq.map((item) => ({
      '@type': 'Question', name: item.question, acceptedAnswer: { '@type': 'Answer', text: item.answer } })) },
  ] };
  return <PageLayout pageSlug={pageSlug} customSchema={schema}>
    <main className="min-h-screen bg-[#190f1b] px-5 pb-20 pt-28 text-[#e5e4e2] sm:px-6 md:pt-36"><div className="mx-auto max-w-7xl">
      <ServerBreadcrumb pageSlug={pageSlug} />
      <p className="mt-8 flex items-center gap-2 text-xs uppercase tracking-widest text-[#d3bb73]"><MapPin size={14} aria-hidden="true" />Województwo {hub.name.toLowerCase()}</p>
      <h1 className="mt-3 max-w-4xl text-3xl font-light uppercase leading-tight sm:text-4xl">{hub.heading}</h1>
      <div className="mt-6 max-w-3xl space-y-4 leading-7 text-white/80">{intro.map((text) => <p key={text}>{text}</p>)}</div>

      <section className="mt-12" aria-labelledby="hub-services">
        <h2 id="hub-services" className="text-xl font-light uppercase">Co robimy {hub.locative}</h2>
        <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {services.map((service) => <li key={service.key}>
            <Link href={service.path} prefetch={false}
              className="group flex h-full flex-col rounded-xl border border-[#d3bb73]/15 bg-white/[0.03] p-4 transition-colors hover:border-[#d3bb73]/50">
              <span className="flex items-start justify-between gap-3 text-white group-hover:text-[#d3bb73]">{service.label}
                <ArrowUpRight size={16} className="mt-1 shrink-0 text-[#d3bb73]" aria-hidden="true" /></span>
              <span className="mt-2 text-sm leading-6 text-white/60">{service.text}</span>
            </Link>
          </li>)}
        </ul>
      </section>

      <section className="mt-12" aria-labelledby="hub-cities">
        <h2 id="hub-cities" className="text-xl font-light uppercase">Miasta, w których działamy {hub.locative}</h2>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {cities.map((city) => <div key={city.slug} className="rounded-xl border border-[#d3bb73]/15 bg-white/[0.03] p-4">
            <h3 className="text-lg font-light text-white">{city.name}</h3>
            <nav aria-label={`Oferta: ${city.name}`} className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {CITY_OFFERS.filter((offer) => indexable(offer.path.replace('/oferta/', '') as CityOffer, city.slug)).map((offer) => <Link key={offer.path} href={`${offer.path}/${city.slug}`} prefetch={false}
                className="text-[#d3bb73] underline underline-offset-4 hover:text-white">{offer.label}</Link>)}
            </nav>
          </div>)}
        </div>
      </section>

      {projects.length > 0 && <section className="mt-12" aria-labelledby="hub-projects">
        <h2 id="hub-projects" className="text-xl font-light uppercase">Nasze realizacje {hub.locative}</h2>
        <ul className="mt-5 grid gap-3 sm:grid-cols-2">
          {projects.slice(0, 6).map((project) => <li key={project.slug}>
            <Link href={`/portfolio/${project.slug}`} prefetch={false}
              className="group flex items-start justify-between gap-3 rounded-xl border border-[#d3bb73]/15 bg-white/[0.03] p-4 hover:border-[#d3bb73]/50">
              <span><span className="block text-white group-hover:text-[#d3bb73]">{project.title}</span>
                <span className="mt-1 block text-sm text-white/55">{project.location || (project.citySlug ? names.get(project.citySlug) : '') || ''}</span></span>
              <ArrowUpRight size={18} className="mt-1 shrink-0 text-[#d3bb73]" aria-hidden="true" />
            </Link>
          </li>)}
        </ul>
      </section>}

      <section className="mt-12" aria-labelledby="hub-steps">
        <h2 id="hub-steps" className="text-xl font-light uppercase">Jak przygotowujemy wydarzenie poza Olsztynem</h2>
        <ol className="mt-5 grid gap-3 md:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step, index) => <li key={step.title} className="rounded-xl border border-[#d3bb73]/15 bg-white/[0.03] p-4">
            <span className="text-xs uppercase tracking-widest text-[#d3bb73]">{String(index + 1).padStart(2, '0')}</span>
            <h3 className="mt-2 text-white">{step.title}</h3>
            <p className="mt-2 text-sm leading-6 text-white/65">{step.text}</p>
          </li>)}
        </ol>
      </section>

      <section className="mt-12 max-w-3xl" aria-labelledby="hub-faq">
        <h2 id="hub-faq" className="text-xl font-light uppercase">Pytania o wydarzenia {hub.locative}</h2>
        <div className="mt-5 divide-y divide-[#d3bb73]/15 border-y border-[#d3bb73]/15">
          {hub.faq.map((item) => <details key={item.question} className="group py-4">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-white">{item.question}<Plus size={18} className="shrink-0 text-[#d3bb73] transition-transform group-open:rotate-45" aria-hidden="true" /></summary>
            <p className="mt-3 text-sm leading-7 text-white/70">{item.answer}</p>
          </details>)}
        </div>
      </section>

      <nav aria-label="Inne województwa" className="mt-12 flex flex-wrap gap-x-7 gap-y-2">
        {REGION_HUBS.filter((other) => other.slug !== hub.slug).map((other) => <Link key={other.slug} href={`/obszar-dzialania/${other.slug}`} prefetch={false}
          className="inline-flex min-h-11 items-center text-[#d3bb73] underline underline-offset-4">{other.name}</Link>)}
        <Link href="/obszar-dzialania" className="inline-flex min-h-11 items-center text-[#d3bb73] underline underline-offset-4">Cały obszar działania</Link>
        <Link href="/poradniki" className="inline-flex min-h-11 items-center text-[#d3bb73] underline underline-offset-4">Poradniki dla organizatorów</Link>
        <Link href="/#kontakt" className="inline-flex min-h-11 items-center text-[#d3bb73] underline underline-offset-4">Zapytaj o termin</Link>
      </nav>
    </div></main>
  </PageLayout>;
}
