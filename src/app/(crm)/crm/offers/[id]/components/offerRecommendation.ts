import type { OfferConfiguration } from '@/lib/CRM/Offers/offerAddons';

export type OfferRecommendation = {
  id: string;
  product_id: string;
  product_variant_id: string | null;
  name: string;
  description: string;
  description_override?: boolean;
  quantity: number;
  days?: number;
  unit: string;
  unit_price: number;
  pricing_configuration?: OfferConfiguration;
  discount_percent?: number;
  image_path: string | null;
  pdf_layout?: 'compact' | 'full_page' | 'visual';
  /** Ceny wariantów w tej ofercie i widoczność wariantów w PDF (propozycja przeniesiona z głównej listy oferty). */
  variant_prices_net?: Record<string, number>;
  show_product_variants_in_pdf?: boolean;
  show_variant_prices_in_pdf?: boolean;
};
