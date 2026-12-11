// Dopasowanie dodatku do wariantu (src/lib/seller/addonVariantMatch.ts): node --experimental-strip-types --test tests/addon-variant-match.test.mts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchAddonVariant } from '../src/lib/seller/tablePackage.ts';

const variants = [{ name: 'Stół blackjack' }, { name: 'Stół poker' }, { name: 'Stół ruletka' }];

test('stoły strefy kasynowej', () => {
  assert.equal(matchAddonVariant('Dodatkowy stół blackjack', variants)?.name, 'Stół blackjack');
  assert.equal(matchAddonVariant('Dopłata — stół ruletka', variants)?.name, 'Stół ruletka');
  assert.equal(matchAddonVariant('Stoły ponad pierwszy', variants), null);
  assert.equal(matchAddonVariant('Dodatkowy stół ruletka', variants)?.name, 'Stół ruletka');
  assert.equal(matchAddonVariant('Logistyka strefy kasynowej', variants), null);
});

test('bez dopasowania przy samym słowie ogólnym i wygrywa dokładniejszy wariant', () => {
  assert.equal(matchAddonVariant('Dodatkowy stół', variants), null);
  assert.equal(matchAddonVariant('Stół ruletka francuska', [{ name: 'Stół ruletka' }, { name: 'Ruletka francuska' }])?.name, 'Ruletka francuska');
});
