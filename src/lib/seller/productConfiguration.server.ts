import 'server-only';
import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { loadConfigurationEquipment } from '@/lib/CRM/Offers/loadConfigurationEquipment';
import { productConfigurationSnapshot, type ProductConfigurator } from '@/lib/CRM/Offers/modularProduct';
import { createConfiguration, type OfferConfiguration, type ProductAddon } from '@/lib/CRM/Offers/offerAddons';
import { createSellerLedPackage, SELLER_LED_PACKAGE_RATE } from './ledPackage';
import type { SellerConfigurationCatalog, SellerComponentRate, SellerConfigurationPresentation } from './productConfiguration';
import { isTablePackage, matchAddonVariant } from './tablePackage';

const IMAGE_BUCKET = 'offer-product-pages';

// This projection never exposes rental prices. Missing individual prices are
// deliberately not inherited from the internal warehouse or treated as free.
export async function sellerConfigurationCatalog(admin: SupabaseClient, partner: string, company: string, product: string, basePrice: number): Promise<SellerConfigurationCatalog> {
  const [source, prices] = await Promise.all([
    admin.from('offer_products').select('name,configuration_schema,pricing_addons,offer_image_path,offer_short_description').eq('id', product).single(),
    admin.from('sales_partner_component_prices').select('component_key,price_net').eq('sales_partner_id', partner).eq('my_company_id', company).eq('product_id', product),
  ]);
  if (source.error || prices.error) throw new Error('Nie udało się odczytać konfiguracji i indywidualnych stawek. Sprawdź wdrożenie migracji konfiguratora sprzedawcy.');
  const rates: SellerComponentRate[] = [];
  const saved = new Map<string, number | null>((prices.data || []).map(r => [r.component_key, r.price_net == null ? null : Number(r.price_net)]));
  const rate = (key: string, label: string) => {
    const price = saved.get(key) ?? null;
    rates.push({ key, label, price });
    return price;
  };
  let configuration: OfferConfiguration;
  if (source.data.configuration_schema?.profile === 'led') {
    configuration = createSellerLedPackage(rate(SELLER_LED_PACKAGE_RATE, 'Kompletny ekran LED — netto / m² / dzień (konstrukcja, procesor, realizator)'));
  } else if (source.data.configuration_schema) {
    const schema = structuredClone(source.data.configuration_schema) as ProductConfigurator;
    schema.multiplier = 1;
    const snapshot = productConfigurationSnapshot(schema);
    if (snapshot.profile === 'warehouse_stage' || (snapshot.profile === 'led' && snapshot.catalog.led_tree)) {
      const tree = snapshot.profile === 'warehouse_stage' ? snapshot.catalog : snapshot.catalog.led_tree!;
      tree.multiplier = 1;
      const equipment = await loadConfigurationEquipment(admin, tree, snapshot.profile === 'led' ? 'led' : 'stage');
      for (const node of Object.values(equipment)) {
        node.rate = rate('equipment:' + node.id, node.name);
        delete node.thumbnail_url;
      }
      if (snapshot.profile === 'warehouse_stage') { snapshot.equipment = equipment; snapshot.loaded_at = 'seller-price-snapshot'; }
      else { snapshot.selection.led_equipment = equipment; snapshot.selection.led_loaded_at = 'seller-price-snapshot'; }
    } else if (snapshot.profile === 'stage') {
      // Legacy profile requires a numeric deck price; NaN is never persisted.
      // The route refuses a quote until this obligatory rate is configured.
      snapshot.catalog.deck_rate = rate('stage:deck', 'Blat 1 × 2 m') ?? 0;
      snapshot.catalog.heights.forEach(h => { h.leg_rate = rate('stage:leg:' + h.cm, 'Noga ' + h.cm + ' cm'); });
      snapshot.catalog.fascia_rate = rate('stage:fascia', 'Mocowanie wysłony');
      snapshot.catalog.skirt_rate = rate('stage:skirt', 'Wysłona');
      snapshot.catalog.carpet_rate = rate('stage:carpet', 'Dywan / m²');
      snapshot.catalog.stairs_rate = rate('stage:stairs', 'Schody');
    } else {
      snapshot.catalog.components.forEach(c => { c.rate = rate('component:' + c.id, c.name); });
    }
    configuration = { version: 1, quantity_source: 'manual', base_unit_price: 0, addons: [], modular: snapshot };
  } else {
    const addons: ProductAddon[] = (source.data.pricing_addons || []).map((a: ProductAddon) => {
      const individual = rate('addon:' + a.id, a.name);
      // Dodatki pakietu (ceny handlowe z katalogu, nie stawki magazynu) — jak cena produktu w portalu
      // (`resolve_seller_product_price`): bez stawki indywidualnej cena katalogowa +20%. Wycena indywidualna w katalogu
      // zostaje „do wyceny przez opiekuna”.
      const fallback = a.price_on_request ? null : Math.round(Number(a.unit_price || 0) * 120) / 100;
      const price = individual ?? fallback;
      // Retain only commercial descriptions, never staffing costs/resources.
      return { id: a.id, name: a.name, description: a.description, kind: a.kind, unit: a.unit,
        included_quantity: a.included_quantity, quantity: a.quantity, enabled: a.enabled,
        unit_price: price ?? 0, price_on_request: price === null, max_quantity: a.max_quantity };
    });
    configuration = createConfiguration(basePrice, addons);
  }
  // Rodzaje pakietu (warianty) — bez nich serwer nie wie, które dodatki liczyć od liczby stołów; błąd odczytu = brak wyceny.
  let variants: VariantRow[] = [];
  if (!configuration.modular && configuration.addons.length) {
    const found = await admin.from('offer_product_variants').select('id,name,offer_image_path,short_description,display_order')
      .eq('product_id', product).eq('is_active', true).eq('partner_portal_visible', true).order('display_order');
    if (found.error) throw new Error('Nie udało się odczytać rodzajów pakietu. Spróbuj ponownie.');
    variants = (found.data || []) as VariantRow[];
  }
  const tableVariants = isTablePackage(configuration, variants) ? variants.map((variant) => ({ id: variant.id, name: variant.name })) : undefined;
  const revision = createHash('sha256').update(JSON.stringify({ configuration, rates, tableVariants })).digest('hex');
  const presentation = configuration.modular ? undefined
    : await addonPresentation(admin, source.data.offer_image_path, source.data.offer_short_description, configuration.addons, variants).catch(() => undefined);
  return { name: source.data.name, revision, configuration, rates, configurable: Boolean(configuration.modular || configuration.addons.length), presentation, table_variants: tableVariants };
}

type VariantRow = { id: string; name: string; offer_image_path: string | null; short_description: string | null };

/** Zdjęcie pakietu i dodatków (dodatek „Dodatkowy stół blackjack” → zdjęcie wariantu „Stół blackjack”). Tylko wygląd. */
async function addonPresentation(admin: SupabaseClient, imagePath: string | null, summary: string | null, addons: ProductAddon[], variants: VariantRow[]): Promise<SellerConfigurationPresentation> {
  const matched = new Map(addons.map((addon) => [addon.id, matchAddonVariant(addon.name, variants)]));
  const paths = [...new Set([imagePath, ...variants.map((variant) => variant.offer_image_path)].filter((path): path is string => Boolean(path)))];
  const urls = new Map<string, string>();
  const direct = paths.filter((path) => /^(?:https?:|\/)/i.test(path));
  direct.forEach((path) => urls.set(path, path));
  const stored = paths.filter((path) => !direct.includes(path));
  if (stored.length) {
    const signed = await admin.storage.from(IMAGE_BUCKET).createSignedUrls(stored, 3600);
    for (const row of signed.data || []) if (row.path && row.signedUrl && !row.error) urls.set(row.path, row.signedUrl);
  }
  return {
    image_url: imagePath ? urls.get(imagePath) || null : null,
    summary: summary || null,
    addons: Object.fromEntries(addons.map((addon) => {
      const variant = matched.get(addon.id);
      return [addon.id, { image_url: variant?.offer_image_path ? urls.get(variant.offer_image_path) || null : null, caption: variant?.short_description || null }];
    })),
    variants: Object.fromEntries(variants.map((variant) => [variant.id, {
      image_url: variant.offer_image_path ? urls.get(variant.offer_image_path) || null : null, caption: variant.short_description || null,
    }])),
  };
}

export { applySellerSelection } from './productSelection';
