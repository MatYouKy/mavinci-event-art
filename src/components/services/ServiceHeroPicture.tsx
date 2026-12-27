import { heroFrameVars, type ServiceHeroMeta } from '@/lib/services/serviceHero';

/**
 * Zdjęcie główne usługi na stronie: kadr 4:3 na telefonie i 16:9 (do 500 px) na komputerze, każdy z własnym punktem
 * i przybliżeniem (`image_metadata.hero`). Na telefonie wersja 800 px, gdy jest zapisana.
 */
export function ServiceHeroPicture({ src, alt, hero }: { src: string; alt: string; hero: ServiceHeroMeta }) {
  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl md:aspect-[16/9] md:max-h-[500px]" style={heroFrameVars(hero)}>
      <picture>
        {hero.mobileSrc && <source media="(max-width: 767px)" srcSet={hero.mobileSrc} />}
        <img
          src={src}
          alt={alt}
          className="absolute inset-0 h-full w-full object-cover [object-position:var(--hero-at-m)] [transform-origin:var(--hero-at-m)] [transform:scale(var(--hero-scale-m))] md:[object-position:var(--hero-at-d)] md:[transform-origin:var(--hero-at-d)] md:[transform:scale(var(--hero-scale-d))]"
        />
      </picture>
    </div>
  );
}
