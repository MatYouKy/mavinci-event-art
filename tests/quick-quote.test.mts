// Szybka wycena (src/lib/seller/quickQuote.ts). Uruchomienie: node --experimental-strip-types --test tests/quick-quote.test.mts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeQuickQuote,
  normalizeQuickQuoteConfig,
  quickQuoteCatalogMap,
  quickQuoteConfigProblems,
  quickQuoteEventTypesFor,
  quickQuoteLevelsFor,
  quickQuoteAvailableAddons,
  quickQuoteOfferTitle,
} from '../src/lib/seller/quickQuote.ts';

const DJ = '11111111-1111-4111-8111-111111111111';
const LIGHT = '22222222-2222-4222-8222-222222222222';
const SOUND = '33333333-3333-4333-8333-333333333333';
const SOUND_S = '33333333-3333-4333-8333-3333333333a1';
const SOUND_L = '33333333-3333-4333-8333-3333333333a2';
const SMOKE = '44444444-4444-4444-8444-444444444444';
const HOUR = '55555555-5555-4555-8555-555555555555';
const LED = '66666666-6666-4666-8666-666666666666';
const GONE = '77777777-7777-4777-8777-777777777777';
const GATSBY = '88888888-8888-4888-8888-888888888888';

const catalog = quickQuoteCatalogMap([
  { id: DJ, name: 'DJ', base_price: 2500, variants: [] },
  { id: LIGHT, name: 'Oświetlenie sali', unit: 'szt.', base_price: 150, variants: [] },
  { id: SOUND, name: 'Nagłośnienie', base_price: null, variants: [
    { id: SOUND_S, name: 'do 120 osób', price_net: 900 },
    { id: SOUND_L, name: 'powyżej 120 osób', price_net: 1600 },
  ] },
  { id: SMOKE, name: 'Ciężki dym', base_price: 1200, variants: [] },
  { id: HOUR, name: 'Dodatkowa godzina', unit: 'h', base_price: 300, variants: [] },
  { id: LED, name: 'Ekran LED', base_price: 5000, configurable: true, variants: [] },
  { id: GATSBY, name: 'Wieczór Gatsby', base_price: 10000, audience_priced: true, variants: [] },
]);

const config = normalizeQuickQuoteConfig({
  version: 1,
  event_types: ['wedding', 'corporate', 'nieznany'],
  levels: [{ key: 'standard', label: 'Standard', description: '' }, { key: 'premium', label: 'Premium', description: '' }],
  packages: [
    { id: 'p1', event_type: '*', level: 'standard', lines: [
      { id: 'a', product_id: DJ, variant_id: null, qty: { mode: 'fixed', value: 1 } },
      { id: 'b', product_id: SOUND, variant_id: SOUND_S, qty: { mode: 'fixed', value: 1 }, guests_max: 120 },
      { id: 'c', product_id: SOUND, variant_id: SOUND_L, qty: { mode: 'fixed', value: 1 }, guests_min: 121 },
      { id: 'd', product_id: HOUR, variant_id: null, qty: { mode: 'per_extra_hour' } },
    ] },
    { id: 'p2', event_type: 'wedding', level: 'premium', lines: [
      { id: 'a', product_id: DJ, variant_id: null, qty: { mode: 'fixed', value: 1 } },
      { id: 'e', product_id: LIGHT, variant_id: null, qty: { mode: 'per_guests', per: 25, min: 4, max: 12 } },
      { id: 'f', product_id: GONE, variant_id: null, qty: { mode: 'fixed', value: 1 } },
    ] },
    { id: 'dup', event_type: 'wedding', level: 'premium', lines: [] },
  ],
  addons: [
    { key: 'smoke', label: 'Ciężki dym', description: '', event_types: ['wedding'], default_on: true, lines: [{ id: 's', product_id: SMOKE, variant_id: null, qty: { mode: 'fixed', value: 1 } }] },
    { key: 'light', label: 'Więcej światła', description: '', event_types: [], default_on: false, lines: [{ id: 'l', product_id: LIGHT, variant_id: null, qty: { mode: 'fixed', value: 2 } }] },
    { key: 'led', label: 'Ekran', description: '', event_types: [], default_on: false, lines: [{ id: 'x', product_id: LED, variant_id: null, qty: { mode: 'fixed', value: 1 } }] },
  ],
  guests: { min: 20, max: 300, step: 10, default: 100 },
  hours: { enabled: true, min: 4, max: 12, default: 8, included: 8 },
});

test('normalizacja pomija nieznane rodzaje i powtórzone pakiety', () => {
  assert.deepEqual(config.event_types, ['wedding', 'corporate']);
  assert.equal(config.packages.length, 2);
  assert.equal(normalizeQuickQuoteConfig(null).levels.length, 3);
  assert.equal(normalizeQuickQuoteConfig({ guests: { min: 50, max: 10, default: 5 } }).guests.max, 50);
});

test('wspólny pakiet i wariant według liczby gości', () => {
  const small = computeQuickQuote(config, catalog, { event_type: 'corporate', level: 'standard', guests: 100, hours: 8, addons: [] });
  assert.deepEqual(small.lines.map((line) => [line.name, line.quantity]), [['DJ', 1], ['Nagłośnienie — do 120 osób', 1]]);
  assert.equal(small.total_net, 3400);
  assert.equal(small.total_gross, 4182);
  const big = computeQuickQuote(config, catalog, { event_type: 'corporate', level: 'standard', guests: 180, hours: 10, addons: [] });
  assert.deepEqual(big.lines.map((line) => [line.name, line.quantity]), [['DJ', 1], ['Nagłośnienie — powyżej 120 osób', 1], ['Dodatkowa godzina', 2]]);
  assert.equal(big.total_net, 2500 + 1600 + 600);
});

test('ilość na gości w granicach, brakujące pozycje osobno, dodatek sumuje się z pakietem', () => {
  const result = computeQuickQuote(config, catalog, { event_type: 'wedding', level: 'premium', guests: 160, hours: 8, addons: ['smoke', 'light', 'led', 'obcy'] });
  const light = result.lines.find((line) => line.product_id === LIGHT);
  assert.equal(light?.quantity, 7 + 2);
  assert.deepEqual(light?.sources, ['level:premium', 'addon:light']);
  assert.ok(result.lines.some((line) => line.product_id === SMOKE));
  assert.deepEqual(result.missing.map((item) => item.reason).sort(), ['configurable', 'product']);
  const few = computeQuickQuote(config, catalog, { event_type: 'wedding', level: 'premium', guests: 30, hours: 8, addons: [] });
  assert.equal(few.lines.find((line) => line.product_id === LIGHT)?.quantity, 4);
  const many = computeQuickQuote(config, catalog, { event_type: 'wedding', level: 'premium', guests: 900, hours: 8, addons: [] });
  assert.equal(many.lines.find((line) => line.product_id === LIGHT)?.quantity, 12);
});

test('dodatek innego rodzaju wydarzenia nie wchodzi do wyceny', () => {
  const result = computeQuickQuote(config, catalog, { event_type: 'corporate', level: 'standard', guests: 100, hours: 8, addons: ['smoke'] });
  assert.ok(!result.lines.some((line) => line.product_id === SMOKE));
});

test('dostępne rodzaje, poziomy i dodatki', () => {
  assert.deepEqual(quickQuoteEventTypesFor(config, catalog).map((type) => type.value), ['wedding', 'corporate']);
  assert.deepEqual(quickQuoteLevelsFor(config, 'wedding', catalog).map((level) => level.key), ['standard', 'premium']);
  assert.deepEqual(quickQuoteLevelsFor(config, 'corporate', catalog).map((level) => level.key), ['standard']);
  assert.deepEqual(quickQuoteAvailableAddons(config, 'corporate', catalog).map((addon) => addon.key), ['light']);
});

test('problemy konfiguracji i tytuł oferty', () => {
  const problems = quickQuoteConfigProblems(config, catalog);
  assert.ok(problems.some((problem) => problem.includes('produktu nie ma w cenniku')));
  assert.ok(problems.some((problem) => problem.includes('konfiguratora')));
  assert.equal(quickQuoteOfferTitle(config, { event_type: 'wedding', level: 'premium', guests: 120, hours: 8, addons: [] }), 'Wesele — Premium, 120 gości');
});

test('pakiet z kalkulatorem osób / stołów nie trafia do wyceny ceną bazową', () => {
  const withGatsby = normalizeQuickQuoteConfig({ ...config, addons: [{ key: 'gatsby', label: 'Gatsby', description: '', event_types: [], default_on: true, lines: [{ id: 'g', product_id: GATSBY, variant_id: null, qty: { mode: 'fixed', value: 1 } }] }] });
  const result = computeQuickQuote(withGatsby, catalog, { event_type: 'corporate', level: 'standard', guests: 150, hours: 8, addons: ['gatsby'] });
  assert.ok(!result.lines.some((line) => line.product_id === GATSBY));
  assert.deepEqual(result.missing.map((item) => item.reason), ['audience']);
  assert.deepEqual(quickQuoteAvailableAddons(withGatsby, 'corporate', catalog), []);
});

test('cena za stół: 1 szt. na 10 osób', () => {
  const perTable = normalizeQuickQuoteConfig({ ...config, packages: [{ id: 't', event_type: '*', level: 'standard', lines: [{ id: 't1', product_id: LIGHT, variant_id: null, qty: { mode: 'per_guests', per: 10 } }] }] });
  assert.equal(computeQuickQuote(perTable, catalog, { event_type: 'wedding', level: 'standard', guests: 125, hours: 8, addons: [] }).lines[0].quantity, 13);
});
