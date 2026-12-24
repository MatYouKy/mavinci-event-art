import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

/*
 * Pierwsza strona po okładce (hero, u547): kim jesteśmy, co robimy i gdzie — z linkami do najważniejszych podstron.
 * Tekst ważny dla wyszukiwarek, przeniesiony z hero bez zmian, żeby okładka została minimalistyczna.
 */
const LINKS = [
  { href: '/oferta', label: 'Organizacja eventów firmowych' },
  { href: '/oferta/technika-sceniczna/olsztyn', label: 'Technika i nagłośnienie w Olsztynie' },
  { href: '/oferta/konferencje/olsztyn', label: 'Obsługa konferencji w Olsztynie' },
  { href: '/obszar-dzialania', label: 'Eventy w całej Polsce' },
];

export default function HomeIntro() {
  return (
    <section className="relative bg-[#1c1f33] py-16 md:py-24" aria-labelledby="home-intro-heading">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 sm:px-6 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-16 lg:px-8">
        <h2 id="home-intro-heading" className="text-2xl font-light leading-snug text-[#d3bb73] sm:text-3xl md:text-4xl">
          Eventy i własna technika w całej Polsce
        </h2>
        <div>
          <p className="text-base font-light leading-relaxed text-white/80 md:text-lg">
            MAVINCI organizuje imprezy firmowe, integracje i konferencje w Olsztynie. Zapewniamy także samą obsługę techniczną: nagłośnienie Meyer Sound, oświetlenie, ekrany LED i streaming. Nasze biuro i magazyn mieszczą się przy ul. Towarowej 20B; realizujemy wydarzenia na Warmii i Mazurach oraz w całej Polsce.
          </p>
          <nav aria-label="Oferta eventowa w Olsztynie" className="mt-8 grid gap-x-8 text-sm sm:grid-cols-2">
            {LINKS.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                className="group flex items-center justify-between gap-3 border-b border-[#d3bb73]/20 py-3 text-[#e5e4e2]/85 transition-colors duration-200 hover:border-[#d3bb73]/60 hover:text-[#d3bb73]"
              >
                {label}
                <ArrowRight className="h-4 w-4 shrink-0 text-[#d3bb73] transition-transform duration-200 group-hover:translate-x-1" aria-hidden="true" />
              </Link>
            ))}
          </nav>
        </div>
      </div>
    </section>
  );
}
