import type { OfferConfiguration } from '@/lib/CRM/Offers/offerAddons';

export type SellerComponentRate = { key: string; label: string; price: number | null };
export type SellerConfigurationCatalog = {
  name: string;
  revision: string;
  configuration: OfferConfiguration;
  rates: SellerComponentRate[];
  configurable: boolean;
  /** Pakiet z dodatkami: zdjęcie pakietu i zdjęcia dodatków (np. stół z wariantu „Stół blackjack”) — tylko wygląd. */
  presentation?: SellerConfigurationPresentation;
  /** Rodzaje (warianty) pakietu liczonego od liczby stołów (`tablePackage.ts`); puste — zwykły pakiet z dodatkami. */
  table_variants?: Array<{ id: string; name: string }>;
};
export type SellerConfigurationPresentation = {
  image_url: string | null;
  summary: string | null;
  addons: Record<string, { image_url: string | null; caption: string | null }>;
  /** Zdjęcie i hasło każdego rodzaju (np. pojedynczy stół) — karty w pakiecie liczonym od liczby stołów. */
  variants?: Record<string, { image_url: string | null; caption: string | null }>;
};
export type SellerConfigurationQuote = {
  id: string;
  configuration: OfferConfiguration;
  price: number;
  name: string;
  description: string;
};
