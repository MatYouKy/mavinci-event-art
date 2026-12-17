// Biblioteka lamp (u499): sprawdzenie opisu lampy, koła gobo / kolorów i kanały trybu — `src/lib/CRM/equipment/fixtureLibrary.ts`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  checkFixtureDefinition, fixtureLibraryFromRow, fixtureModeRows, fixtureWheels,
} from '../src/lib/CRM/equipment/fixtureLibrary.ts';

/** Opisy z migracji startowej (8 lamp riggu z biblioteki Mavinci LIVE). */
const seeds = (() => {
  const sql = readFileSync(new URL('../supabase/migrations/20261215180000_equipment_fixture_library.sql', import.meta.url), 'utf8');
  return [...sql.matchAll(/\('([\da-f-]{36})'::uuid, '((?:[^']|'')*)'::jsonb\)/g)].map((m) => ({ id: m[1], definition: JSON.parse(m[2].replace(/''/g, "'")) }));
})();

test('opisy z migracji przechodzą sprawdzenie', () => {
  assert.equal(seeds.length, 8);
  for (const seed of seeds) {
    const check = checkFixtureDefinition(seed.definition);
    assert.equal(check.error, null, `${seed.definition.manufacturer} ${seed.definition.model}: ${check.error}`);
    assert.equal(check.definition?.source, 'crm');
  }
});

test('koła gobo i kolorów z zakresów kanałów (Stairville BSW-350)', () => {
  const bsw = seeds.find((s) => s.definition.basedOn === 'mavinci/wulkan-bsw')!;
  const wheels = fixtureWheels(checkFixtureDefinition(bsw.definition).definition!);
  const kinds = wheels.map((w) => bsw.definition.channels[w.key].attribute);
  assert.deepEqual(kinds.filter((k) => k === 'gobo' || k === 'gobo2'), ['gobo', 'gobo2']);
  assert.ok(kinds.includes('colorWheel'));
  assert.ok(wheels.every((w) => w.slots.length > 0));
});

test('odrzuca złe opisy i liczy kanały trybu', () => {
  assert.match(checkFixtureDefinition(null).error!, /obiektem/);
  assert.match(checkFixtureDefinition({ manufacturer: 'A', model: 'B', channels: {}, modes: [] }).error!, /kanałów/);
  const base = { manufacturer: 'A', model: 'B', channels: { Dim: { attribute: 'intensity', name: 'Dimmer' } }, modes: [{ name: '2 kan.', channels: ['Dim', null] }] };
  assert.match(checkFixtureDefinition({ ...base, modes: [{ name: 'x', channels: ['Nie ma'] }] }).error!, /nieznany kanał/);
  assert.match(checkFixtureDefinition({ ...base, channels: { Dim: { attribute: 'intensity', ranges: [{ from: 10, to: 300, label: '' }] } } }).error!, /0–255/);
  const def = checkFixtureDefinition(base).definition!;
  assert.deepEqual(fixtureModeRows(def, def.modes[0]).map((r) => [r.dmx, r.key]), [[1, 'Dim'], [2, null]]);
  assert.equal(fixtureLibraryFromRow({ equipment_id: 'e', definition: base, updated_at: 'x' })?.definition.model, 'B');
  assert.equal(fixtureLibraryFromRow({ equipment_id: 'e', definition: {} }), null);
});
