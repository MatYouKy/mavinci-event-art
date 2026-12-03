/*
 * Obszar działania MAVINCI — huby województw (/obszar-dzialania/[wojewodztwo]). Baza i jedyny adres: Olsztyn (biuro i magazyn,
 * ul. Towarowa 20B); pozostałe województwa obsługujemy z dojazdem (bez oddziałów i fikcyjnych adresów). Miasta każdego
 * województwa pochodzą z `schema_org_places` (te same co strony ofert w miastach), realizacje — z portfolio (`event_city_slug`).
 * Teksty opisują, jak pracujemy w regionie — bez wymyślonych obiektów, realizacji i certyfikatów.
 * Pełna oferta w każdym regionie (u350): `REGION_SERVICES` — eventy firmowe, konferencje, nagłośnienie Meyer Sound, ekrany LED,
 * technika sceniczna, streaming, integracje, quizy i teleturnieje, wieczory tematyczne, kasyno, DJ, symulatory VR — z linkami
 * do stron ofert; kolejność w województwie — `services` (Warmia i Mazury: eventy i atrakcje, regiony wyjazdowe: konferencje i technika).
 */

export type RegionFaq = { question: string; answer: string };

/** Data ostatniej zmiany treści hubów (lastmod w mapie strony) — zmień przy edycji tekstów regionów. */
export const REGION_HUBS_UPDATED = '2026-12-03';
export type RegionHub = {
  slug: string;
  /** Nazwa w nawigacji i okruszkach. */
  name: string;
  /** Pełna nazwa jednostki (schema.org AdministrativeArea). */
  areaName: string;
  /** „na Pomorzu”, „na Mazowszu”… */
  locative: string;
  heading: string;
  metaTitle: string;
  metaDescription: string;
  /** Akapity wstępu; `{{cities}}` — miasta regionu z bazy. */
  intro: string[];
  faq: RegionFaq[];
  /** Główne miasta na stronie głównej (slug, nazwa). */
  featured: Array<[string, string]>;
  /** Kolejność usług z `REGION_SERVICES` na stronie województwa. */
  services: string[];
};

/** Usługa MAVINCI na stronach obszaru działania — tylko to, co robimy naprawdę (sprzęt: Meyer Sound LINA, ekrany LED, światło). */
export type RegionService = { key: string; path: string; label: string; text: string };

export const REGION_SERVICES: RegionService[] = [
  { key: 'eventy', path: '/agencja-eventowa', label: 'Eventy firmowe',
    text: 'Organizacja eventów firmowych od scenariusza po realizację: program, prowadzący, oprawa i technika z jednej ręki.' },
  { key: 'konferencje', path: '/oferta/konferencje', label: 'Konferencje i szkolenia',
    text: 'Obsługa techniczna konferencji: nagłośnienie sali, mikrofony, prezentacje, ekrany i realizatorzy przez cały program.' },
  { key: 'naglosnienie', path: '/uslugi/systemy-line-array-meyer-sound-lina', label: 'Nagłośnienie Meyer Sound',
    text: 'Własny system Meyer Sound LINA — od sal konferencyjnych po gale i koncerty.' },
  { key: 'led', path: '/uslugi/ekrany-led-do-konferencji-i-gal', label: 'Ekrany LED',
    text: 'Ekrany LED na scenę konferencji i gali — obraz z prezentacji, kamer i transmisji.' },
  { key: 'streaming', path: '/oferta/streaming', label: 'Streaming i wydarzenia hybrydowe',
    text: 'Transmisje konferencji i gal: realizacja wielokamerowa, dźwięk, prezentacje i nagrania.' },
  { key: 'technika', path: '/oferta/technika-sceniczna', label: 'Technika sceniczna i oświetlenie',
    text: 'Scena, oświetlenie i multimedia z realizatorami — sprzęt dobrany do sali i programu.' },
  { key: 'integracje', path: '/oferta/integracje', label: 'Integracje firmowe',
    text: 'Integracje i teambuilding ze scenariuszem, muzyką i własnym zapleczem technicznym.' },
  { key: 'teleturnieje', path: '/oferta/quizy-teleturnieje', label: 'Quizy i teleturnieje',
    text: 'Teleturnieje z prowadzącym, systemem buzzerów i rankingiem drużyn — na integracje i konferencje.' },
  { key: 'wieczory', path: '/oferta/wieczory-tematyczne', label: 'Wieczory tematyczne',
    text: 'Imprezy tematyczne, np. Gatsby, Las Vegas czy PRL — ze scenariuszem, muzyką i dekoracjami.' },
  { key: 'kasyno', path: '/oferta/kasyno', label: 'Kasyno eventowe',
    text: 'Stoły do ruletki, blackjacka i pokera z krupierami — atrakcja gali i wieczoru firmowego.' },
  { key: 'dj', path: '/oferta/dj-eventowy', label: 'DJ eventowy',
    text: 'Oprawa muzyczna gal, bankietów i imprez firmowych z własnym nagłośnieniem i światłem.' },
  { key: 'vr', path: '/oferta/symulatory-vr', label: 'Symulatory VR',
    text: 'Symulatory wirtualnej rzeczywistości jako atrakcja eventu firmowego.' },
];

const ALL_SERVICES = REGION_SERVICES.map((service) => service.key);
/** Regiony wyjazdowe: najpierw konferencje i technika (z tym jeździmy najczęściej), potem eventy i atrakcje. */
const TRAVEL_SERVICES = ['konferencje', 'naglosnienie', 'led', 'streaming', 'technika', 'eventy', 'integracje', 'teleturnieje', 'wieczory', 'kasyno', 'dj', 'vr'];

/** Usługi województwa w jego kolejności. */
export const hubServices = (hub: RegionHub) => hub.services
  .map((key) => REGION_SERVICES.find((service) => service.key === key))
  .filter((service): service is RegionService => Boolean(service));

export const REGION_HUBS: RegionHub[] = [
  {
    slug: 'warminsko-mazurskie',
    name: 'Warmińsko-mazurskie',
    areaName: 'województwo warmińsko-mazurskie',
    locative: 'na Warmii i Mazurach',
    heading: 'Eventy, konferencje i technika eventowa na Warmii i Mazurach',
    metaTitle: 'Agencja eventowa Warmia i Mazury – eventy, LED, streaming | MAVINCI',
    metaDescription: 'Eventy firmowe, integracje, teleturnieje i konferencje na Warmii i Mazurach. Własny sprzęt: Meyer Sound, ekrany LED, światło, streaming. Baza w Olsztynie.',
    intro: [
      'Warmia i Mazury to nasz region. Biuro i magazyn MAVINCI mieszczą się przy ul. Towarowej 20B w Olsztynie, więc do hoteli, sal konferencyjnych i obiektów nad jeziorami przyjeżdżamy z własnym sprzętem i ekipą prosto z bazy.',
      'Organizujemy imprezy firmowe, integracje, gale, wieczory tematyczne, quizy i teleturnieje oraz kasyno eventowe, a także zapewniamy samą obsługę techniczną konferencji: nagłośnienie Meyer Sound LINA, ekrany LED, oświetlenie, multimedia i streaming. Obsługujemy m.in. {{cities}}.',
      'Przy wydarzeniach w hotelach nad jeziorami ustalamy z obiektem godziny dojazdu i montażu, a przy imprezach plenerowych — zasilanie i wariant na wypadek złej pogody.',
    ],
    faq: [
      { question: 'Czy obsługujecie wydarzenia poza Olsztynem?', answer: 'Tak. Z bazy w Olsztynie dojeżdżamy do miejscowości w całym województwie — do hoteli nad jeziorami, sal konferencyjnych i obiektów plenerowych. Koszt dojazdu podajemy osobno w ofercie, przed potwierdzeniem rezerwacji.' },
      { question: 'Czy można zamówić samą technikę bez organizacji eventu?', answer: 'Tak. Dostarczamy samo nagłośnienie, ekrany LED, oświetlenie albo streaming razem z realizatorami — także do wydarzenia organizowanego przez hotel lub inną agencję.' },
      { question: 'Czy przygotujecie cały wieczór firmowy z atrakcjami?', answer: 'Tak. Łączymy program z atrakcjami — integracją, teleturniejem, wieczorem tematycznym, kasynem eventowym albo oprawą DJ — i z własną techniką sceniczną, więc całość koordynuje jedna ekipa.' },
    ],
    featured: [['olsztyn', 'Olsztyn'], ['ostroda', 'Ostróda'], ['ilawa', 'Iława'], ['elblag', 'Elbląg'], ['mragowo', 'Mrągowo'],
      ['mikolajki', 'Mikołajki'], ['gizycko', 'Giżycko'], ['elk', 'Ełk'], ['ketrzyn', 'Kętrzyn'], ['szczytno', 'Szczytno']],
    services: ALL_SERVICES,
  },
  {
    slug: 'pomorskie',
    name: 'Pomorskie',
    areaName: 'województwo pomorskie',
    locative: 'na Pomorzu',
    heading: 'Eventy, konferencje i technika eventowa w Trójmieście i na Pomorzu',
    metaTitle: 'Eventy i konferencje Trójmiasto i Pomorze – technika | MAVINCI',
    metaDescription: 'Konferencje, gale, integracje i eventy firmowe w Gdańsku, Gdyni, Sopocie i na Pomorzu. Meyer Sound, ekrany LED i streaming — przyjeżdżamy z Olsztyna.',
    intro: [
      'Na Pomorze przyjeżdżamy z naszej bazy w Olsztynie z własnym sprzętem i realizatorami. Obsługujemy konferencje, gale i wydarzenia firmowe w Trójmieście i w obiektach w regionie — m.in. {{cities}}.',
      'Pracujemy jako organizator całego wydarzenia — z programem, integracją, teleturniejem albo wieczorem tematycznym — lub jako zaplecze techniczne hotelu i agencji: nagłośnienie Meyer Sound LINA, ekrany LED, oświetlenie, multimedia, kamery i streaming.',
      'Dojazd i montaż planujemy z wyprzedzeniem: godziny wjazdu, rozładunek i zasilanie ustalamy z obiektem, a przy większych realizacjach ekipa przyjeżdża dzień wcześniej.',
    ],
    faq: [
      { question: 'Ile kosztuje dojazd z Olsztyna na Pomorze?', answer: 'Koszt transportu sprzętu i ekipy liczymy według odległości i liczby kursów i podajemy osobno w ofercie. Przy wydarzeniach wielodniowych uwzględniamy też nocleg ekipy — wszystko widzisz przed potwierdzeniem.' },
      { question: 'Czy współpracujecie z hotelami i agencjami z Trójmiasta?', answer: 'Tak. Dołączamy do zespołu hotelu lub agencji jako wykonawca techniki: dostarczamy sprzęt, montujemy go i prowadzimy realizację zgodnie z programem wydarzenia.' },
      { question: 'Czy na Pomorzu zorganizujecie też atrakcje, nie tylko technikę?', answer: 'Tak. Integracje, quizy i teleturnieje, wieczory tematyczne, kasyno eventowe i oprawę DJ przywozimy tak samo jak technikę — z naszą ekipą i sprzętem z Olsztyna.' },
    ],
    featured: [['gdansk', 'Gdańsk'], ['gdynia', 'Gdynia'], ['sopot', 'Sopot']],
    services: TRAVEL_SERVICES,
  },
  {
    slug: 'mazowieckie',
    name: 'Mazowieckie',
    areaName: 'województwo mazowieckie',
    locative: 'na Mazowszu',
    heading: 'Eventy, konferencje i technika eventowa w Warszawie i na Mazowszu',
    metaTitle: 'Eventy i konferencje Warszawa i Mazowsze – technika | MAVINCI',
    metaDescription: 'Konferencje, wydarzenia hybrydowe, gale i integracje w Warszawie i na Mazowszu. Meyer Sound, ekrany LED, streaming i realizatorzy z Olsztyna.',
    intro: [
      'Do Warszawy i na Mazowsze przyjeżdżamy z Olsztyna z własnym sprzętem i ekipą. Obsługujemy konferencje, szkolenia, gale i wydarzenia firmowe w hotelach konferencyjnych i salach eventowych — m.in. {{cities}}.',
      'Możesz powierzyć nam całe wydarzenie — razem z integracją, teleturniejem czy wieczorem tematycznym — albo tylko technikę: nagłośnienie Meyer Sound LINA, ekrany LED, oświetlenie, obsługę prezentacji oraz streaming dla uczestników online.',
      'Przed wydarzeniem ustalamy z obiektem warunki techniczne — zasilanie, rozładunek, czas na montaż i próbę — żeby program ruszył punktualnie.',
    ],
    faq: [
      { question: 'Czy realizujecie wydarzenia hybrydowe w Warszawie?', answer: 'Tak. Zapewniamy kamery, realizację obrazu i dźwięku oraz transmisję na wybraną platformę. Połączenie internetowe i scenariusz transmisji ustalamy z obiektem przed wydarzeniem.' },
      { question: 'Jak wcześnie zarezerwować termin?', answer: 'Najlepiej z wyprzedzeniem, szczególnie w sezonie konferencyjnym. Termin potwierdzamy po ustaleniu zakresu oraz dostępności sprzętu i ekipy; koszt dojazdu z Olsztyna widzisz osobno w ofercie.' },
      { question: 'Czy po konferencji poprowadzicie też część wieczorną?', answer: 'Tak. Po części merytorycznej możemy przejść do gali albo wieczoru firmowego z atrakcjami — teleturniejem, kasynem eventowym, wieczorem tematycznym lub DJ-em — na tym samym sprzęcie, bez zmiany ekipy.' },
    ],
    featured: [['warszawa', 'Warszawa'], ['plock', 'Płock']],
    services: TRAVEL_SERVICES,
  },
  {
    slug: 'kujawsko-pomorskie',
    name: 'Kujawsko-pomorskie',
    areaName: 'województwo kujawsko-pomorskie',
    locative: 'w województwie kujawsko-pomorskim',
    heading: 'Eventy, konferencje i technika eventowa w Bydgoszczy, Toruniu i regionie',
    metaTitle: 'Eventy i konferencje Bydgoszcz i Toruń – technika | MAVINCI',
    metaDescription: 'Konferencje, gale, integracje i eventy firmowe w Bydgoszczy, Toruniu i Grudziądzu. Meyer Sound, ekrany LED i streaming — przyjeżdżamy z Olsztyna.',
    intro: [
      'W województwie kujawsko-pomorskim obsługujemy konferencje, gale i wydarzenia firmowe, przyjeżdżając z naszej bazy w Olsztynie z własnym sprzętem i realizatorami — m.in. {{cities}}.',
      'Zakres dopasowujemy do wydarzenia: od samego nagłośnienia sali i obsługi prezentacji, przez ekrany LED i oświetlenie sceny, po streaming i organizację całego eventu z programem i atrakcjami — integracją, teleturniejem albo wieczorem tematycznym.',
      'Dojazd, godziny montażu i wymagania techniczne obiektu ustalamy przed potwierdzeniem — w ofercie osobno widzisz koszt transportu sprzętu i ekipy.',
    ],
    faq: [
      { question: 'Czy dojeżdżacie do mniejszych miejscowości w regionie?', answer: 'Tak. Obsługujemy także obiekty poza dużymi miastami — hotele, dworki i sale plenerowe. Koszt dojazdu zależy od odległości od Olsztyna i podajemy go w ofercie.' },
      { question: 'Czy możecie dołączyć do wydarzenia organizowanego przez inną agencję?', answer: 'Tak. Pracujemy też jako zaplecze techniczne agencji i hoteli: dostarczamy sprzęt, montujemy go i prowadzimy realizację według ich scenariusza.' },
    ],
    featured: [['bydgoszcz', 'Bydgoszcz'], ['torun', 'Toruń'], ['grudziadz', 'Grudziądz']],
    services: TRAVEL_SERVICES,
  },
];

/** Oferty dostępne w każdym mieście z listy lokalizacji (te same miasta co w sitemapach ofert). */
export const CITY_OFFERS: Array<{ path: string; label: string }> = [
  { path: '/oferta/konferencje', label: 'Konferencje' },
  { path: '/oferta/technika-sceniczna', label: 'Technika sceniczna' },
  { path: '/oferta/wieczory-tematyczne', label: 'Wieczory tematyczne' },
  { path: '/oferta/kasyno', label: 'Kasyno' },
];

const plain = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L');

/** „Województwo Pomorskie” / „województwo mazowieckie” → slug województwa („pomorskie”, „warminsko-mazurskie”). */
export function regionSlug(region: string | null | undefined) {
  return plain(String(region || '')).toLowerCase().replace(/^wojewodztwo\s+/, '').trim().replace(/\s+/g, '-');
}

export const regionHub = (slug: string) => REGION_HUBS.find((hub) => hub.slug === slug) || null;

/** „Gdańsk, Gdynia, Sopot i Wejherowo”. */
export function cityList(names: string[]) {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} i ${names[names.length - 1]}`;
}
