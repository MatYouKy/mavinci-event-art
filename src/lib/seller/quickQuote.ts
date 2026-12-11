/*
 * Szybka wycena w portalu sprzedawcy (`docs/seller-quick-quote.md`).
 *
 * Hotel ustawia kilka rzeczy na jednym ekranie (rodzaj wydarzenia, liczba gości, czas, poziom, dodatki) i od razu widzi cenę.
 * Reguły ustawia MAVINCI w CRM (Sprzedawcy → „Szybka wycena”), osobno dla każdej marki: który pakiet produktów odpowiada
 * poziomowi i rodzajowi wydarzenia, jak ilości rosną z liczbą gości i godzinami, jakie są dodatki. Z wyniku powstaje zwykła
 * oferta z katalogu (`save_seller_portal_offer_v5`) — ceny i tak liczy baza z cennika sprzedawcy, tu tylko je pokazujemy.
 *
 * Plik bez zależności od przeglądarki i serwera (portal, podgląd w CRM, testy: `tests/quick-quote.test.mts`).
 */

export const QUICK_QUOTE_EVENT_TYPES = [
  { value: 'wedding', label: 'Wesele' },
  { value: 'corporate', label: 'Event firmowy' },
  { value: 'party', label: 'Przyjęcie / impreza' },
  { value: 'gala', label: 'Gala' },
  { value: 'conference', label: 'Konferencja' },
  { value: 'other', label: 'Inne wydarzenie' },
] as const;
export type QuickQuoteEventType = (typeof QUICK_QUOTE_EVENT_TYPES)[number]['value'];
/** Pakiet dla każdego rodzaju wydarzenia, który nie ma własnego. */
export const QUICK_QUOTE_ANY = '*';

export type QuickQuoteQty =
  /** Stała ilość. */
  | { mode: 'fixed'; value: number }
  /** 1 sztuka na każde rozpoczęte `per` osób, w granicach min–max. */
  | { mode: 'per_guests'; per: number; min?: number | null; max?: number | null }
  /** Tyle, ile godzin ponad czas w cenie (`hours.included`). */
  | { mode: 'per_extra_hour' };

export type QuickQuoteLine = {
  id: string;
  product_id: string;
  variant_id: string | null;
  qty: QuickQuoteQty;
  /** Pozycja tylko od / do tej liczby gości (np. większe nagłośnienie od 120 osób). */
  guests_min?: number | null;
  guests_max?: number | null;
};

export type QuickQuoteLevel = { key: string; label: string; description: string };
export type QuickQuotePackage = { id: string; event_type: string; level: string; lines: QuickQuoteLine[] };
export type QuickQuoteAddon = {
  key: string;
  label: string;
  description: string;
  /** Puste — przy każdym rodzaju wydarzenia. */
  event_types: string[];
  /** Włączony od razu po wyborze poziomu. */
  default_on: boolean;
  lines: QuickQuoteLine[];
};

export type QuickQuoteConfig = {
  version: 1;
  event_types: QuickQuoteEventType[];
  levels: QuickQuoteLevel[];
  packages: QuickQuotePackage[];
  addons: QuickQuoteAddon[];
  guests: { min: number; max: number; step: number; default: number };
  hours: { enabled: boolean; min: number; max: number; default: number; included: number };
};

export type QuickQuoteCatalogVariant = { id: string; name: string; price_net: number | null; description?: string | null; short_description?: string | null; offer_image_path?: string | null };
export type QuickQuoteCatalogProduct = {
  id: string;
  name: string;
  unit?: string | null;
  base_price: number | null;
  configurable?: boolean;
  /** Pakiet z kalkulatorem osób / stołów (`sales_packages.audience_pricing`) — portal liczy go jeszcze ceną bazową. */
  audience_priced?: boolean;
  description?: string | null;
  offer_description?: string | null;
  offer_short_description?: string | null;
  offer_image_path?: string | null;
  variants: QuickQuoteCatalogVariant[];
};

export type QuickQuoteInput = {
  event_type: string;
  level: string;
  guests: number;
  hours: number;
  addons: string[];
};

export type QuickQuoteResultLine = {
  key: string;
  product_id: string;
  variant_id: string | null;
  name: string;
  description: string;
  unit: string;
  quantity: number;
  unit_price: number;
  total: number;
  image_path: string | null;
  /** Skąd pozycja: pakiet poziomu albo dodatek (klucz). */
  sources: string[];
};

export type QuickQuoteMissing = { line_id: string; product_id: string; reason: 'product' | 'variant' | 'price' | 'configurable' | 'audience' };

export type QuickQuoteResult = {
  lines: QuickQuoteResultLine[];
  total_net: number;
  total_gross: number;
  /** Pozycje z reguł, których nie ma w cenniku sprzedawcy (portal je pomija, CRM pokazuje w podglądzie). */
  missing: QuickQuoteMissing[];
  package_id: string | null;
};

export const QUICK_QUOTE_VAT = 0.23;
export const QUICK_QUOTE_LIMITS = { levels: 5, addons: 16, packages: 60, lines: 30, guestsMax: 5000, hoursMax: 24, text: 300 } as const;

// ─── Konfiguracja ────────────────────────────────────────────────────────────────────────────────────────────────────

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[a-z0-9_-]{1,40}$/;
const int = (value: unknown, fallback: number, min: number, max: number) => {
  const number = Math.round(Number(value));
  return Number.isFinite(number) ? Math.min(Math.max(number, min), max) : fallback;
};
const optInt = (value: unknown, min: number, max: number) =>
  value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : int(value, min, min, max);
const text = (value: unknown, max: number = QUICK_QUOTE_LIMITS.text) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const eventTypeValues = QUICK_QUOTE_EVENT_TYPES.map((type) => type.value) as string[];

export const QUICK_QUOTE_DEFAULT_LEVELS: QuickQuoteLevel[] = [
  { key: 'standard', label: 'Standard', description: 'Wszystko, czego potrzeba, w rozsądnej cenie.' },
  { key: 'premium', label: 'Premium', description: 'Więcej światła, lepszy dźwięk, efekt na ważne momenty.' },
  { key: 'wow', label: 'Efekt WOW', description: 'Pełna oprawa, o której goście będą opowiadać.' },
];

export function emptyQuickQuoteConfig(): QuickQuoteConfig {
  return {
    version: 1,
    event_types: ['wedding', 'corporate', 'party'],
    levels: QUICK_QUOTE_DEFAULT_LEVELS.map((level) => ({ ...level })),
    packages: [],
    addons: [],
    guests: { min: 20, max: 400, step: 10, default: 100 },
    hours: { enabled: true, min: 4, max: 12, default: 8, included: 8 },
  };
}

function normalizeQty(raw: any): QuickQuoteQty {
  if (raw?.mode === 'per_guests') {
    const min = optInt(raw.min, 0, 999);
    const max = optInt(raw.max, 1, 999);
    return { mode: 'per_guests', per: int(raw.per, 50, 1, QUICK_QUOTE_LIMITS.guestsMax), min, max: max !== null && min !== null && max < min ? min : max };
  }
  if (raw?.mode === 'per_extra_hour') return { mode: 'per_extra_hour' };
  return { mode: 'fixed', value: int(raw?.value, 1, 1, 999) };
}

function normalizeLines(raw: unknown): QuickQuoteLine[] {
  if (!Array.isArray(raw)) return [];
  const lines: QuickQuoteLine[] = [];
  for (const item of raw.slice(0, QUICK_QUOTE_LIMITS.lines)) {
    if (!item || typeof item !== 'object' || !UUID.test(String((item as any).product_id || ''))) continue;
    const variant = (item as any).variant_id;
    const guestsMin = optInt((item as any).guests_min, 0, QUICK_QUOTE_LIMITS.guestsMax);
    const guestsMax = optInt((item as any).guests_max, 0, QUICK_QUOTE_LIMITS.guestsMax);
    lines.push({
      id: KEY.test(String((item as any).id || '')) || UUID.test(String((item as any).id || '')) ? String((item as any).id) : `l${lines.length + 1}`,
      product_id: String((item as any).product_id),
      variant_id: typeof variant === 'string' && UUID.test(variant) ? variant : null,
      qty: normalizeQty((item as any).qty),
      guests_min: guestsMin,
      guests_max: guestsMax !== null && guestsMin !== null && guestsMax < guestsMin ? guestsMin : guestsMax,
    });
  }
  return lines;
}

/** Konfiguracja z bazy albo z edytora — zawsze poprawny kształt (nieznane pola i błędne wartości pomija). */
export function normalizeQuickQuoteConfig(raw: unknown): QuickQuoteConfig {
  const base = emptyQuickQuoteConfig();
  if (!raw || typeof raw !== 'object') return base;
  const source = raw as Record<string, any>;
  const eventTypes = Array.isArray(source.event_types)
    ? [...new Set(source.event_types.filter((value: unknown) => typeof value === 'string' && eventTypeValues.includes(value)))] as QuickQuoteEventType[]
    : base.event_types;
  const levelKeys = new Set<string>();
  const levels = ((Array.isArray(source.levels) ? source.levels : base.levels) as any[])
    .slice(0, QUICK_QUOTE_LIMITS.levels)
    .map((level: any) => ({ key: text(level?.key, 40).toLowerCase(), label: text(level?.label, 60), description: text(level?.description) }))
    .filter((level: QuickQuoteLevel) => KEY.test(level.key) && level.label && !levelKeys.has(level.key) && levelKeys.add(level.key));
  const packages = ((Array.isArray(source.packages) ? source.packages : []) as any[])
    .slice(0, QUICK_QUOTE_LIMITS.packages)
    .map((item: any, index: number) => ({
      id: KEY.test(String(item?.id || '')) || UUID.test(String(item?.id || '')) ? String(item.id) : `p${index + 1}`,
      event_type: item?.event_type === QUICK_QUOTE_ANY || eventTypeValues.includes(item?.event_type) ? String(item.event_type) : QUICK_QUOTE_ANY,
      level: text(item?.level, 40),
      lines: normalizeLines(item?.lines),
    }))
    .filter((item: QuickQuotePackage) => levelKeys.has(item.level));
  // Jeden pakiet na parę (rodzaj, poziom) — pierwszy wygrywa.
  const seenPackages = new Set<string>();
  const uniquePackages = packages.filter((item: QuickQuotePackage) => {
    const key = `${item.event_type}|${item.level}`;
    if (seenPackages.has(key)) return false;
    seenPackages.add(key);
    return true;
  });
  const addonKeys = new Set<string>();
  const addons = ((Array.isArray(source.addons) ? source.addons : []) as any[])
    .slice(0, QUICK_QUOTE_LIMITS.addons)
    .map((addon: any) => ({
      key: text(addon?.key, 40).toLowerCase(),
      label: text(addon?.label, 60),
      description: text(addon?.description),
      event_types: Array.isArray(addon?.event_types) ? [...new Set<string>(addon.event_types.filter((value: unknown) => typeof value === 'string' && eventTypeValues.includes(value)))] : [],
      default_on: addon?.default_on === true,
      lines: normalizeLines(addon?.lines),
    }))
    .filter((addon: QuickQuoteAddon) => KEY.test(addon.key) && addon.label && !addonKeys.has(addon.key) && addonKeys.add(addon.key));
  const guestsMin = int(source.guests?.min, base.guests.min, 1, QUICK_QUOTE_LIMITS.guestsMax);
  const guestsMax = Math.max(int(source.guests?.max, base.guests.max, 1, QUICK_QUOTE_LIMITS.guestsMax), guestsMin);
  const hoursMin = int(source.hours?.min, base.hours.min, 1, QUICK_QUOTE_LIMITS.hoursMax);
  const hoursMax = Math.max(int(source.hours?.max, base.hours.max, 1, QUICK_QUOTE_LIMITS.hoursMax), hoursMin);
  return {
    version: 1,
    event_types: eventTypes,
    levels,
    packages: uniquePackages,
    addons,
    guests: {
      min: guestsMin,
      max: guestsMax,
      step: int(source.guests?.step, base.guests.step, 1, 100),
      default: int(source.guests?.default, base.guests.default, guestsMin, guestsMax),
    },
    hours: {
      enabled: source.hours?.enabled !== false,
      min: hoursMin,
      max: hoursMax,
      default: int(source.hours?.default, base.hours.default, hoursMin, hoursMax),
      included: int(source.hours?.included, base.hours.included, 0, QUICK_QUOTE_LIMITS.hoursMax),
    },
  };
}

// ─── Wycena ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const round2 = (value: number) => Math.round(value * 100) / 100;

export function quickQuoteLineQuantity(line: QuickQuoteLine, guests: number, hours: number, config: Pick<QuickQuoteConfig, 'hours'>): number {
  if (line.guests_min !== null && line.guests_min !== undefined && guests < line.guests_min) return 0;
  if (line.guests_max !== null && line.guests_max !== undefined && guests > line.guests_max) return 0;
  const qty = line.qty;
  if (qty.mode === 'fixed') return qty.value;
  if (qty.mode === 'per_extra_hour') return config.hours.enabled ? Math.max(0, Math.round(hours) - config.hours.included) : 0;
  let value = Math.ceil(Math.max(guests, 0) / qty.per);
  if (qty.min !== null && qty.min !== undefined) value = Math.max(value, qty.min);
  if (qty.max !== null && qty.max !== undefined) value = Math.min(value, qty.max);
  return Math.max(value, 0);
}

export type QuickQuoteResolved =
  | { ok: true; name: string; description: string; unit: string; price: number; image_path: string | null }
  | { ok: false; reason: QuickQuoteMissing['reason'] };

/** Produkt i wariant z katalogu (cennik sprzedawcy albo katalog MAVINCI w podglądzie). */
export function resolveQuickQuoteLine(line: Pick<QuickQuoteLine, 'product_id' | 'variant_id'>, catalog: Map<string, QuickQuoteCatalogProduct>): QuickQuoteResolved {
  const product = catalog.get(line.product_id);
  if (!product) return { ok: false, reason: 'product' };
  if (product.configurable) return { ok: false, reason: 'configurable' };
  if (product.audience_priced) return { ok: false, reason: 'audience' };
  if (line.variant_id) {
    const variant = product.variants.find((item) => item.id === line.variant_id);
    if (!variant) return { ok: false, reason: 'variant' };
    if (variant.price_net === null || variant.price_net === undefined || !Number.isFinite(Number(variant.price_net))) return { ok: false, reason: 'price' };
    return {
      ok: true,
      name: `${product.name} — ${variant.name}`,
      description: variant.description || variant.short_description || product.offer_description || product.description || '',
      unit: product.unit || 'szt.',
      price: Number(variant.price_net),
      image_path: variant.offer_image_path || product.offer_image_path || null,
    };
  }
  if (product.base_price === null || product.base_price === undefined || !Number.isFinite(Number(product.base_price))) return { ok: false, reason: 'price' };
  return {
    ok: true,
    name: product.name,
    description: product.offer_description || product.description || '',
    unit: product.unit || 'szt.',
    price: Number(product.base_price),
    image_path: product.offer_image_path || null,
  };
}

export const quickQuoteCatalogMap = <T extends QuickQuoteCatalogProduct>(catalog: T[]) => new Map<string, T>(catalog.map((product) => [product.id, product] as const));

/** Pakiet dla rodzaju wydarzenia i poziomu: własny rodzaju, a bez niego — wspólny („każdy rodzaj”). */
export function quickQuotePackageFor(config: QuickQuoteConfig, eventType: string, level: string) {
  return config.packages.find((item) => item.level === level && item.event_type === eventType)
    || config.packages.find((item) => item.level === level && item.event_type === QUICK_QUOTE_ANY)
    || null;
}

export function quickQuoteAddonsFor(config: QuickQuoteConfig, eventType: string) {
  return config.addons.filter((addon) => addon.event_types.length === 0 || addon.event_types.includes(eventType));
}

const linesAvailable = (lines: QuickQuoteLine[], catalog: Map<string, QuickQuoteCatalogProduct>) =>
  lines.some((line) => resolveQuickQuoteLine(line, catalog).ok);

/** Poziomy, które da się wycenić dla tego rodzaju wydarzenia (pakiet z co najmniej jedną pozycją z cennika). */
export function quickQuoteLevelsFor(config: QuickQuoteConfig, eventType: string, catalog: Map<string, QuickQuoteCatalogProduct>) {
  return config.levels.filter((level) => {
    const found = quickQuotePackageFor(config, eventType, level.key);
    return Boolean(found && linesAvailable(found.lines, catalog));
  });
}

/** Rodzaje wydarzeń z co najmniej jednym poziomem do wyceny. */
export function quickQuoteEventTypesFor(config: QuickQuoteConfig, catalog: Map<string, QuickQuoteCatalogProduct>) {
  return QUICK_QUOTE_EVENT_TYPES.filter((type) => config.event_types.includes(type.value) && quickQuoteLevelsFor(config, type.value, catalog).length > 0);
}

export function quickQuoteAvailableAddons(config: QuickQuoteConfig, eventType: string, catalog: Map<string, QuickQuoteCatalogProduct>) {
  return quickQuoteAddonsFor(config, eventType).filter((addon) => linesAvailable(addon.lines, catalog));
}

/**
 * Pozycje i cena dla ustawień hotelu. Ta sama pozycja z pakietu i z dodatku sumuje się w jednej linii (oferta nie przyjmuje
 * powtórzonych pozycji katalogu). Pozycje bez ceny w cenniku pomija i zwraca w `missing`.
 */
export function computeQuickQuote(config: QuickQuoteConfig, catalog: Map<string, QuickQuoteCatalogProduct>, input: QuickQuoteInput): QuickQuoteResult {
  const guests = int(input.guests, config.guests.default, 0, QUICK_QUOTE_LIMITS.guestsMax);
  const hours = int(input.hours, config.hours.default, 0, QUICK_QUOTE_LIMITS.hoursMax);
  const chosenPackage = quickQuotePackageFor(config, input.event_type, input.level);
  const sources: Array<{ source: string; lines: QuickQuoteLine[] }> = [];
  if (chosenPackage) sources.push({ source: `level:${chosenPackage.level}`, lines: chosenPackage.lines });
  const allowedAddons = new Map(quickQuoteAddonsFor(config, input.event_type).map((addon) => [addon.key, addon]));
  for (const key of input.addons) {
    const addon = allowedAddons.get(key);
    if (addon) sources.push({ source: `addon:${addon.key}`, lines: addon.lines });
  }
  const merged = new Map<string, QuickQuoteResultLine>();
  const missing: QuickQuoteMissing[] = [];
  for (const { source, lines } of sources) {
    for (const line of lines) {
      const quantity = quickQuoteLineQuantity(line, guests, hours, config);
      if (quantity <= 0) continue;
      const resolved = resolveQuickQuoteLine(line, catalog);
      if (!resolved.ok) {
        missing.push({ line_id: line.id, product_id: line.product_id, reason: resolved.reason });
        continue;
      }
      const key = `${line.product_id}:${line.variant_id || 'base'}`;
      const current = merged.get(key);
      if (current) {
        current.quantity += quantity;
        current.total = round2(current.unit_price * current.quantity);
        if (!current.sources.includes(source)) current.sources.push(source);
      } else {
        merged.set(key, {
          key,
          product_id: line.product_id,
          variant_id: line.variant_id,
          name: resolved.name,
          description: resolved.description,
          unit: resolved.unit,
          quantity,
          unit_price: resolved.price,
          total: round2(resolved.price * quantity),
          image_path: resolved.image_path,
          sources: [source],
        });
      }
    }
  }
  const lines = [...merged.values()];
  const totalNet = round2(lines.reduce((sum, line) => sum + line.total, 0));
  return { lines, total_net: totalNet, total_gross: round2(totalNet * (1 + QUICK_QUOTE_VAT)), missing, package_id: chosenPackage?.id || null };
}

export const quickQuoteEventTypeLabel = (value: string) =>
  value === QUICK_QUOTE_ANY ? 'Każdy rodzaj' : QUICK_QUOTE_EVENT_TYPES.find((type) => type.value === value)?.label || 'Inne wydarzenie';

export const quickQuoteMissingLabel: Record<QuickQuoteMissing['reason'], string> = {
  product: 'produktu nie ma w cenniku',
  variant: 'wariantu nie ma w cenniku',
  price: 'brak ceny w cenniku',
  configurable: 'produkt wymaga konfiguratora (scena, LED) — nie nadaje się do szybkiej wyceny',
  audience: 'pakiet z kalkulatorem osób / stołów — w szybkiej wycenie jeszcze nie działa (użyj produktu z ceną za stół lub osobę i ilości „według liczby gości”)',
};

/** Tytuł oferty z szybkiej wyceny, np. „Wesele — Premium, 120 gości”. */
export function quickQuoteOfferTitle(config: QuickQuoteConfig, input: QuickQuoteInput) {
  const level = config.levels.find((item) => item.key === input.level)?.label;
  return [quickQuoteEventTypeLabel(input.event_type), [level, `${input.guests} gości`].filter(Boolean).join(', ')].filter(Boolean).join(' — ');
}

/** Opis oferty: ustawienia, z których powstała (czytelne dla opiekuna i klienta). */
export function quickQuoteOfferDescription(config: QuickQuoteConfig, input: QuickQuoteInput) {
  const addons = config.addons.filter((addon) => input.addons.includes(addon.key)).map((addon) => addon.label);
  const parts = [`Liczba gości: ${input.guests}.`];
  if (config.hours.enabled) parts.push(`Czas obsługi: ${input.hours} h.`);
  if (addons.length) parts.push(`Dodatki: ${addons.join(', ')}.`);
  return parts.join(' ');
}

/** Problemy konfiguracji do pokazania w edytorze CRM (pusta lista — gotowe). */
export function quickQuoteConfigProblems(config: QuickQuoteConfig, catalog: Map<string, QuickQuoteCatalogProduct>): string[] {
  const problems: string[] = [];
  if (!config.event_types.length) problems.push('Zaznacz co najmniej jeden rodzaj wydarzenia.');
  if (!config.levels.length) problems.push('Dodaj co najmniej jeden poziom.');
  for (const type of config.event_types) {
    if (!config.levels.some((level) => quickQuotePackageFor(config, type, level.key)?.lines.length)) {
      problems.push(`${quickQuoteEventTypeLabel(type)}: żaden poziom nie ma pozycji — hotel nie zobaczy tego rodzaju.`);
    }
  }
  const check = (where: string, lines: QuickQuoteLine[]) => {
    for (const line of lines) {
      const resolved = resolveQuickQuoteLine(line, catalog);
      if (!resolved.ok) problems.push(`${where}: ${quickQuoteMissingLabel[resolved.reason]}.`);
    }
  };
  for (const item of config.packages) {
    const level = config.levels.find((entry) => entry.key === item.level)?.label || item.level;
    check(`${quickQuoteEventTypeLabel(item.event_type)} · ${level}`, item.lines);
  }
  for (const addon of config.addons) {
    if (!addon.lines.length) problems.push(`Dodatek „${addon.label}” nie ma pozycji.`);
    check(`Dodatek „${addon.label}”`, addon.lines);
  }
  return [...new Set(problems)];
}
