/*
 * Pakiet „na sztuki z rodzajami” (np. Strefa kasynowa, `docs/seller-portal.md`): sprzedawca wybiera, ile stołów każdego
 * rodzaju (warianty produktu ze zdjęciami), a cena wynika z dodatków katalogu:
 * - cena pakietu = 1 stół,
 * - dodatki „ponad limit” w jednostce „stół” (np. „Stoły ponad pierwszy”, w pakiecie 1) liczą się od łącznej liczby stołów,
 * - dodatki ilościowe w jednostce „stół” z nazwą wariantu (np. „Dopłata — stół ruletka”) liczą się od liczby stołów tego
 *   rodzaju.
 * Ta sama funkcja w przeglądarce (cena na żywo) i na serwerze (wycena zapisywana do oferty — przeglądarce nie ufamy).
 * Test: tests/table-package.test.mts.
 */

// Dopasowanie dodatku do wariantu po nazwie: „Dodatkowy stół ruletka” / „Dopłata — stół ruletka” ↔ „Stół ruletka”.
const GENERIC = new Set(['dodatkowy', 'dodatkowa', 'dodatkowe', 'dodatkowych', 'kolejny', 'kolejna', 'doplata', 'stol', 'stoly', 'stolow', 'szt', 'sztuka', 'zestaw', 'i', 'z', 'za', 'do', 'na']);
const words = (text: string) => text.toLocaleLowerCase('pl-PL').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l')
  .split(/[^a-z0-9]+/).filter((word) => word && !GENERIC.has(word));

/** Wariant, którego wszystkie charakterystyczne słowa są w nazwie dodatku (najdłuższe dopasowanie wygrywa). */
export function matchAddonVariant<T extends { name: string }>(addonName: string, variants: T[]): T | null {
  const addon = new Set(words(addonName));
  let best: T | null = null;
  let bestScore = 0;
  for (const variant of variants) {
    const own = words(variant.name);
    if (!own.length || !own.every((word) => addon.has(word))) continue;
    if (own.length > bestScore) { best = variant; bestScore = own.length; }
  }
  return best;
}

export const TABLE_UNIT = 'stół';
export const TABLE_MAX_PER_KIND = 20;

type Addon = { id: string; name: string; kind: string; unit: string; quantity: number; enabled: boolean };
type Configuration<A extends Addon> = { addons: A[] } & Record<string, unknown>;
export type TableVariant = { id: string; name: string };
export type TableCounts = Record<string, number>;

/** Pakiet liczony od liczby stołów: są warianty (rodzaje) i dodatek „ponad limit” w jednostce „stół”. */
export const isTablePackage = (configuration: { addons: Addon[] } | null | undefined, variants: TableVariant[] | null | undefined) =>
  Boolean(configuration && variants?.length && configuration.addons.some((addon) => addon.kind === 'over_limit' && addon.unit === TABLE_UNIT));

/** Dodatek sterowany liczbą stołów (ukryty w portalu — ilość wynika z wyboru rodzajów). */
export const isTableDrivenAddon = (addon: Addon) => addon.unit === TABLE_UNIT && (addon.kind === 'over_limit' || addon.kind === 'quantity');

export function normalizeTableCounts(variants: TableVariant[], counts: unknown): TableCounts {
  const source = counts && typeof counts === 'object' ? (counts as Record<string, unknown>) : {};
  return Object.fromEntries(variants.map((variant) => {
    const value = Math.round(Number(source[variant.id]));
    return [variant.id, Number.isFinite(value) ? Math.min(Math.max(value, 0), TABLE_MAX_PER_KIND) : 0];
  }));
}

export const tableTotal = (counts: TableCounts) => Object.values(counts).reduce((sum, value) => sum + value, 0);

/** Ilości dodatków z liczby stołów każdego rodzaju (zapamiętane w `seller_table_counts` do ponownej edycji). */
export function applyTableCounts<A extends Addon, C extends Configuration<A>>(configuration: C, variants: TableVariant[], counts: unknown): C {
  const normalized = normalizeTableCounts(variants, counts);
  const total = tableTotal(normalized);
  const addons = configuration.addons.map((addon) => {
    if (addon.unit !== TABLE_UNIT) return addon;
    if (addon.kind === 'over_limit') return { ...addon, quantity: total, enabled: total > 0 };
    if (addon.kind === 'quantity') {
      const variant = matchAddonVariant(addon.name, variants);
      if (!variant) return addon;
      const quantity = normalized[variant.id] || 0;
      return { ...addon, quantity, enabled: quantity > 0 };
    }
    return addon;
  });
  return { ...configuration, addons, seller_table_counts: normalized } as C;
}

/** Zapamiętany wybór rodzajów (edycja pozycji oferty); bez niego — 1 stół pierwszego rodzaju. */
export function tableCountsFrom(configuration: Record<string, unknown> | null | undefined, variants: TableVariant[]): TableCounts {
  const saved = configuration?.seller_table_counts;
  if (saved && typeof saved === 'object' && tableTotal(normalizeTableCounts(variants, saved)) > 0) return normalizeTableCounts(variants, saved);
  return normalizeTableCounts(variants, variants[0] ? { [variants[0].id]: 1 } : {});
}

/** „2 × Stół blackjack, 1 × Stół ruletka” — do opisu pozycji oferty i podsumowania. */
export const tableCountsSummary = (variants: TableVariant[], counts: TableCounts) =>
  variants.filter((variant) => (counts[variant.id] || 0) > 0).map((variant) => `${counts[variant.id]} × ${variant.name}`).join(', ');
