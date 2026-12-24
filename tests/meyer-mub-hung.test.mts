// Uchwyt U MUB-MINA/LINA podwieszony (u537) — `src/lib/CRM/visualizations/visualizationMeyer.ts` (to samo w `meyer.py` i na Macu).
// Uruchamianie: node --experimental-transform-types --test tests/meyer-mub-hung.test.mts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { meyerHardwareRef, meyerHardwareSide, meyerHardwareTilts, meyerRig } from '../src/lib/CRM/visualizations/visualizationMeyer.ts';

const entry = { mapp: { model: 'LINA', array_frame: 'MG-MINA forward' } } as any;
const rig = (params: Record<string, unknown>, tilt = 0) => meyerRig({ kind: 'speaker', params, tilt } as any, entry)!;
const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

test('podwieszony: płyta w punkcie elementu, skrzynia pod nią', () => {
  const r = rig({ hardware: 'mub', stack: 'flown', count: 1 });
  assert.equal(r.hardware?.kind, 'mub');
  assert.equal(r.hardware?.hung, true);
  assert.equal(r.hardware?.adapter, false);
  near(r.cabinets[0].x, -0.0142);
  near(r.cabinets[0].z, -(0.0185 + 0.1065));
  near(r.bounds.z1, 0);
  assert.deepEqual(r.warnings, []);
});

test('odbicie układu z podłoża: w dół 15° podwieszony = w górę 15° na podłożu', () => {
  const down = rig({ hardware: 'mub', stack: 'flown', count: 1 }, 15);
  const ground = rig({ hardware: 'mub', stack: 'ground', count: 1, pole_mount: false }, -15);
  assert.equal(down.hardware?.reversed, false);
  near(down.cabinets[0].x, ground.cabinets[0].x);
  near(down.cabinets[0].z, -ground.cabinets[0].z);
  const up = rig({ hardware: 'mub', stack: 'flown', count: 1 }, -8);
  assert.equal(up.hardware?.reversed, true);
  assert.deepEqual(up.warnings, []);
});

test('limity Meyer Sound i kąty do wyboru', () => {
  assert.equal(meyerHardwareRef('mub', 3, true), 0);
  assert.equal(meyerHardwareRef('mub', 3), 2);
  assert.ok(rig({ hardware: 'mub', stack: 'flown', count: 1 }, -12).warnings.length);
  assert.deepEqual(rig({ hardware: 'mub', stack: 'flown', count: 2 }, 20).warnings, []);
  assert.ok(rig({ hardware: 'mub', stack: 'flown', count: 2 }, 7).warnings.length);
  assert.ok(rig({ hardware: 'mub', stack: 'flown', count: 4 }).warnings.some((w) => w.includes('kratownicy')));
  assert.ok(rig({ hardware: 'mub', stack: 'flown', count: 6 }).warnings.some((w) => w.includes('najwyżej 5')));
  assert.deepEqual(meyerHardwareTilts(rig({ hardware: 'mub', stack: 'flown', count: 2 })), [-10, 0, 5, 10, 20]);
  const single = meyerHardwareTilts(rig({ hardware: 'mub', stack: 'flown', count: 1 }));
  assert.equal(single[0], -10);
  assert.equal(single[single.length - 1], 20);
});

test('rysunek z boku: uchwyt nad skrzynią', () => {
  const r = rig({ hardware: 'mub', stack: 'flown', count: 1 });
  const side = meyerHardwareSide(r)[0];
  assert.ok(side.every(([, z]) => z <= 1e-9));
  near(Math.min(...side.map(([, z]) => z)), -0.1087);
});
