// Pakiet liczony od liczby stołów (src/lib/seller/tablePackage.ts) z cennikiem strefy kasynowej (decyzja 11.12.2026):
// 1 stół 1800, 2 stoły 3000, 3 stoły 4500, każdy kolejny +1500, ruletka +400, logistyka 700 (ceny katalogowe netto).
// Uruchomienie: node --experimental-strip-types --test tests/table-package.test.mts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyTableCounts, isTablePackage, tableCountsFrom, tableCountsSummary } from '../src/lib/seller/tablePackage.ts';

const variants = [{ id: 'bj', name: 'Stół blackjack' }, { id: 'pk', name: 'Stół poker' }, { id: 'rl', name: 'Stół ruletka' }];
const addon = (id: string, name: string, kind: string, unit: string, unit_price: number, included_quantity = 0, quantity = 0) =>
  ({ id, name, kind, unit, unit_price, included_quantity, quantity, enabled: quantity > 0, description: '' });
const configuration = {
  version: 1, base_unit_price: 1800,
  addons: [
    addon('log', 'Logistyka strefy kasynowej', 'quantity', 'realizacja', 700, 0, 1),
    addon('a', 'Stoły ponad pierwszy', 'over_limit', 'stół', 1200, 1),
    addon('b', 'Stoły od trzeciego — dopłata', 'over_limit', 'stół', 300, 2),
    addon('r', 'Dopłata — stół ruletka', 'quantity', 'stół', 400),
  ],
};
// Jak configurationPrice: cena pakietu + dodatki (ponad limit — tylko nadwyżka).
const price = (c: typeof configuration) => c.base_unit_price + c.addons.reduce((sum, a) =>
  sum + a.unit_price * (a.kind === 'over_limit' ? Math.max(0, a.quantity - a.included_quantity) : a.enabled || a.kind === 'quantity' ? a.quantity : 0), 0);
const total = (counts: Record<string, number>) => price(applyTableCounts(configuration, variants, counts));

test('cennik stołów kasynowych', () => {
  assert.ok(isTablePackage(configuration, variants));
  assert.equal(total({ bj: 1 }), 1800 + 700);
  assert.equal(total({ rl: 1 }), 2200 + 700);
  assert.equal(total({ bj: 1, pk: 1 }), 3000 + 700);
  assert.equal(total({ bj: 1, pk: 1, rl: 1 }), 4500 + 400 + 700);
  assert.equal(total({ bj: 2, pk: 1, rl: 1 }), 6000 + 400 + 700);
  assert.equal(total({ bj: 3, pk: 2 }), 7500 + 700);
});

test('ilości z przeglądarki nie mają znaczenia, liczy się wybór rodzajów', () => {
  const forged = { ...configuration, addons: configuration.addons.map((a) => ({ ...a, quantity: 0 })) };
  const applied = applyTableCounts(forged, variants, { bj: 1, pk: 1, rl: 1, obcy: 9 });
  assert.equal(applied.addons.find((a) => a.id === 'a')?.quantity, 3);
  assert.equal(applied.addons.find((a) => a.id === 'r')?.quantity, 1);
  assert.equal(applied.addons.find((a) => a.id === 'log')?.quantity, 0, 'logistyki nie zmienia');
  assert.deepEqual(applied.seller_table_counts, { bj: 1, pk: 1, rl: 1 });
});

test('zapamiętany wybór, domyślnie 1 stół, opis', () => {
  assert.deepEqual(tableCountsFrom({ seller_table_counts: { rl: 2 } }, variants), { bj: 0, pk: 0, rl: 2 });
  assert.deepEqual(tableCountsFrom(null, variants), { bj: 1, pk: 0, rl: 0 });
  assert.equal(tableCountsSummary(variants, { bj: 2, pk: 0, rl: 1 }), '2 × Stół blackjack, 1 × Stół ruletka');
  assert.ok(!isTablePackage({ addons: [addon('x', 'Stół', 'quantity', 'stół', 1)] }, variants));
});
