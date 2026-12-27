import { heroFrameStyle, serviceThumbFrame } from '@/lib/services/serviceHero';

/**
 * Miniaturka usługi w karcie (u556): wypełnia rodzica (`relative` z proporcjami karty) z kadrem z edytora
 * (`image_metadata.desktop.position`). Efekt najechania (powiększenie) — na zewnętrznej warstwie, żeby nie zgubić kadru.
 */
export function ServiceThumb({ src, alt, imageMetadata, hoverClassName = '', loading = 'lazy' }: {
  src: string;
  alt: string;
  imageMetadata: unknown;
  hoverClassName?: string;
  loading?: 'lazy' | 'eager';
}) {
  return (
    <div className={`absolute inset-0 overflow-hidden ${hoverClassName}`}>
      <img src={src} alt={alt} loading={loading} className="absolute inset-0 h-full w-full object-cover" style={heroFrameStyle(serviceThumbFrame(imageMetadata))} />
    </div>
  );
}
