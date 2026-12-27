/** Pola edytora usługi, które może zaproponować asystent AI (u556) — wspólne dla serwera i edytora. */
export type ServiceAiField = 'longDescription' | 'features' | 'technicalSpecs' | 'seoTitle' | 'seoDescription' | 'seoKeywords';
export const SERVICE_AI_FIELDS: ServiceAiField[] = ['longDescription', 'features', 'technicalSpecs', 'seoTitle', 'seoDescription', 'seoKeywords'];

export const SERVICE_AI_LABELS: Record<ServiceAiField, string> = {
  longDescription: 'Szczegółowy opis',
  features: 'Co oferujemy',
  technicalSpecs: 'Specyfikacja techniczna',
  seoTitle: 'Tytuł SEO',
  seoDescription: 'Opis SEO',
  seoKeywords: 'Słowa kluczowe',
};

export const SERVICE_AI_LIMITS = {
  longDescription: 3000,
  feature: 90,
  featuresMin: 5,
  featuresMax: 10,
  seoTitle: 60,
  seoDescriptionMin: 140,
  seoDescription: 160,
  keywordsMin: 6,
  keywordsMax: 12,
};

export type ServiceAiSpec = { key: string; value: string };

export type ServiceAiResult = {
  longDescription?: string;
  features?: string[];
  /** `applicable: false` — usługa bez parametrów technicznych (np. koordynacja); `reason` — jedno zdanie dlaczego. */
  technicalSpecs?: { applicable: boolean; reason: string; items: ServiceAiSpec[] };
  seoTitle?: string;
  seoDescription?: string;
  seoKeywords?: string[];
  model: string;
};
