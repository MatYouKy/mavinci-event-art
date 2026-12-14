import 'server-only';
import type { NativeContext } from './auth';
import {
  QUICK_QUOTE_ANY,
  QUICK_QUOTE_EVENT_TYPES,
  QUICK_QUOTE_LIMITS,
  QUICK_QUOTE_VAT,
  computeQuickQuote,
  normalizeQuickQuoteConfig,
  quickQuoteAvailableAddons,
  quickQuoteCatalogMap,
  quickQuoteConfigProblems,
  quickQuoteEventTypesFor,
  quickQuoteLevelsFor,
  quickQuoteMissingLabel,
  type QuickQuoteCatalogProduct,
  type QuickQuoteConfig,
} from '@/lib/seller/quickQuote';

/*
 * Sprzedawcy → „Szybka wycena” w aplikacji na Maca (1:1 z `QuickQuoteEditor` w CRM): reguły szybkiej wyceny w portalu, osobno
 * dla marki, i podgląd „tak zobaczy hotel” (ceny katalogowe MAVINCI). Logikę wyceny liczy ten serwer tą samą funkcją co portal
 * (`src/lib/seller/quickQuote.ts`), aplikacja tylko ją pokazuje. Zapis: `save_seller_quick_quote_config` (kontrola wersji).
 *   GET  op=quickQuote                         — marki z regułami, katalog, rodzaje wydarzeń, limity, prawo zapisu
 *   POST op=quickQuotePreview {config, input?} — problemy reguł, dostępne rodzaje / poziomy (z ceną) / dodatki (z dopłatą), wynik
 *   POST op=quickQuoteSave {company, config, active, version}
 */

type CatalogRow = QuickQuoteCatalogProduct & { category?: string | null };
type BrandRow = {
  my_company_id: string; name: string; is_active: boolean; config: unknown; version: number;
  updated_at: string | null; updated_by_name: string | null; sellers: number;
};

function fail(message: string, status = 400): never {
  throw Object.assign(new Error(message), { status });
}

const UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const missingMigration = (code?: string) => ['PGRST202', '42883'].includes(code || '');

async function catalogRows(ctx: NativeContext): Promise<CatalogRow[]> {
  const { data, error } = await ctx.supabase.rpc('get_seller_quick_quote_catalog');
  if (error) fail(missingMigration(error.code) ? 'Szybka wycena wymaga migracji 20261212350000_seller_quick_quote_and_tester.sql.' : error.message || 'Nie udało się wczytać katalogu.', error.code === '42501' ? 403 : 400);
  return (data || []) as CatalogRow[];
}

export async function quickQuoteEditor(ctx: NativeContext) {
  const [configs, catalog] = await Promise.all([ctx.supabase.rpc('get_seller_quick_quote_configs'), catalogRows(ctx)]);
  if (configs.error) {
    fail(missingMigration(configs.error.code) ? 'Szybka wycena wymaga migracji 20261212350000_seller_quick_quote_and_tester.sql.'
      : configs.error.message || 'Nie udało się wczytać reguł.', configs.error.code === '42501' ? 403 : 400);
  }
  const data = (configs.data || {}) as { brands?: BrandRow[]; can_manage?: boolean };
  return {
    canManage: data.can_manage === true,
    brands: (data.brands || []).map((row) => ({
      id: row.my_company_id,
      name: row.name,
      isActive: row.is_active === true,
      version: Number(row.version) || 0,
      updatedAt: row.updated_at,
      updatedByName: row.updated_by_name,
      sellers: Number(row.sellers) || 0,
      config: normalizeQuickQuoteConfig(row.config),
    })),
    catalog: catalog.map((product) => ({
      id: product.id,
      name: product.name,
      unit: product.unit || null,
      category: product.category || null,
      basePrice: product.base_price ?? null,
      configurable: product.configurable === true,
      audiencePriced: product.audience_priced === true,
      variants: (product.variants || []).map((variant) => ({ id: variant.id, name: variant.name, priceNet: variant.price_net ?? null })),
    })),
    eventTypes: QUICK_QUOTE_EVENT_TYPES.map((type) => ({ value: type.value, label: type.label })),
    any: QUICK_QUOTE_ANY,
    limits: QUICK_QUOTE_LIMITS,
  };
}

const num = (value: unknown, fallback: number) => (Number.isFinite(Number(value)) ? Math.round(Number(value)) : fallback);

export async function quickQuotePreview(ctx: NativeContext, body: Record<string, unknown>) {
  const config: QuickQuoteConfig = normalizeQuickQuoteConfig(body.config);
  const catalog = quickQuoteCatalogMap(await catalogRows(ctx));
  const raw = (body.input && typeof body.input === 'object' ? body.input : {}) as Record<string, unknown>;

  // Jak `QuickQuoteCalculator`: rodzaj i poziom zawsze z dostępnych, poziom domyślnie drugi (środkowy), suwaki w granicach.
  const eventTypes = quickQuoteEventTypesFor(config, catalog);
  const eventType = eventTypes.some((type) => type.value === raw.event_type) ? String(raw.event_type) : eventTypes[0]?.value || '';
  const levels = quickQuoteLevelsFor(config, eventType, catalog);
  const level = levels.some((item) => item.key === raw.level) ? String(raw.level) : levels[Math.min(1, levels.length - 1)]?.key || '';
  const addons = quickQuoteAvailableAddons(config, eventType, catalog);
  const typeChanged = raw.event_type !== eventType || !Array.isArray(raw.addons);
  const chosen = typeChanged
    ? addons.filter((addon) => addon.default_on).map((addon) => addon.key)
    : (raw.addons as unknown[]).map(String).filter((key) => addons.some((addon) => addon.key === key));
  const guests = Math.min(Math.max(num(raw.guests, config.guests.default), config.guests.min), config.guests.max);
  const hours = Math.min(Math.max(num(raw.hours, config.hours.default), config.hours.min), config.hours.max);
  const input = { event_type: eventType, level, guests, hours, addons: chosen };
  const result = computeQuickQuote(config, catalog, input);

  return {
    problems: quickQuoteConfigProblems(config, catalog),
    input,
    eventTypes: eventTypes.map((type) => ({ value: type.value, label: type.label })),
    levels: levels.map((item) => ({
      key: item.key, label: item.label, description: item.description,
      totalNet: computeQuickQuote(config, catalog, { ...input, level: item.key }).total_net,
    })),
    addons: addons.map((addon) => {
      const without = computeQuickQuote(config, catalog, { ...input, addons: input.addons.filter((key) => key !== addon.key) }).total_net;
      const withAddon = computeQuickQuote(config, catalog, { ...input, addons: [...new Set([...input.addons, addon.key])] }).total_net;
      return { key: addon.key, label: addon.label, description: addon.description, defaultOn: addon.default_on, delta: Math.round((withAddon - without) * 100) / 100 };
    }),
    result: {
      lines: result.lines.map((line) => ({ key: line.key, name: line.name, unit: line.unit, quantity: line.quantity, unitPrice: line.unit_price, total: line.total })),
      totalNet: result.total_net,
      totalGross: result.total_gross,
      vat: QUICK_QUOTE_VAT,
      missing: [...new Set(result.missing.map((item) => quickQuoteMissingLabel[item.reason]))],
    },
  };
}

export async function quickQuoteSave(ctx: NativeContext, body: Record<string, unknown>) {
  const company = String(body.company || '');
  if (!UUID.test(company)) fail('Wybierz markę.');
  const config = normalizeQuickQuoteConfig(body.config);
  const active = body.active === true;
  if (active && !config.packages.some((item) => item.lines.length)) fail('Włącz szybką wycenę dopiero, gdy co najmniej jeden poziom ma pozycje.');
  const { data, error } = await ctx.supabase.rpc('save_seller_quick_quote_config', {
    p_company: company, p_config: config, p_active: active, p_expected_version: num(body.version, 0),
  });
  if (error) fail(error.message || 'Nie udało się zapisać reguł.', error.code === '42501' ? 403 : error.code === '40001' ? 409 : 400);
  return {
    ok: true,
    version: Number((data as { version?: number } | null)?.version) || num(body.version, 0) + 1,
    message: active ? 'Zapisano — hotele widzą szybką wycenę' : 'Zapisano — szybka wycena jest wyłączona dla hoteli',
  };
}
