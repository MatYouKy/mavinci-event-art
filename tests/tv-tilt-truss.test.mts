// Telewizor na kratownicy i pochył telewizora (u578) — `src/lib/CRM/visualizations/visualizationStructures.ts` (to samo na Macu
// — `SceneStructures.Tv`, i w cad-service — `structures.tv_spec`, test `test_tv_tilt_truss`).
// Uruchamianie: node --experimental-transform-types --test tests/tv-tilt-truss.test.mts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TRUSS, TV, TV_STANDS, tvBodyExtent, tvFootprint, tvMeshes, tvSpec, tvTilted, tvTop, tvTrussDrop,
} from '../src/lib/CRM/visualizations/visualizationStructures.ts';

const toshiba = { name: 'Telewizor TV TOSHIBA 65"', brand: 'TOSHIBA', model: '65"', size_m: { w: 1.462, d: 0.074, h: 0.843 } } as any;
const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const xs = (spec: ReturnType<typeof tvSpec>, part: number) => {
  const p = tvMeshes(spec)[part].positions;
  const out: number[] = [];
  for (let i = 0; i < p.length; i += 3) out.push(p[i]);
  return out;
};

test('na kratownicy: punkt elementu — spód rury, domyślnie wierzch telewizora ok. 5 cm pod rurą', () => {
  const spec = tvSpec({ mount: 'truss' }, toshiba, null);
  assert.equal(tvTrussDrop(0.843), 0.5);
  near(spec.drop, 0.5);
  near(spec.center, TRUSS.chord - 0.5);
  const face = TRUSS.chord + TV.truss.coupler.front + TV.truss.arm.t;
  near(spec.x, face + TV.truss.rails.t + 0.074 / 2);
  assert.ok(-(spec.center + 0.843 / 2) >= TV.truss.drop.gap);
  // Obrys: od tyłu pierścienia półzłącza do czoła telewizora; wierzch — półzłącza nad rurą.
  const f = tvFootprint(spec);
  near(f.x0, -(TRUSS.chord + TV.truss.coupler.ring));
  near(f.x1, spec.x + 0.074 / 2);
  near(tvTop(spec), 2 * TRUSS.chord + TV.truss.coupler.ring);
  assert.deepEqual(tvMeshes(spec).map((m) => m.color), [TV.colors.frame, TV.colors.glass, TV.colors.back, TV.colors.stand, TV.colors.coupler]);
  // Środek ekranu pod rurą w zakresie 0–3 m.
  near(tvSpec({ mount: 'truss', drop: 9 }, toshiba, null).drop, TV.truss.drop.max);
});

test('pochył: obudowa i szyny wokół osi za szynami, nic za płytą uchwytu', () => {
  for (const params of [{ mount: 'truss', tilt: 20 }, { mount: 'truss', tilt: -10, drop: 0 }, { mount: 'stand', tilt: 15 }, { mount: 'wall', tilt: 12 }]) {
    const spec = tvSpec(params, toshiba, null);
    const face = spec.mount === 'stand' ? TV_STANDS.ava1500.pole.upper[1] / 2 + TV_STANDS.ava1500.plate.t
      : spec.mount === 'wall' ? TV.wall : TRUSS.chord + TV.truss.coupler.front + TV.truss.arm.t;
    assert.ok(spec.px > face, `${spec.mount}: oś odsunięta od płyty`);
    for (const x of xs(spec, 0)) assert.ok(x >= face - 1e-6, `${spec.mount}: obudowa za płytą (${x})`);
    // Czoło po pochyleniu: normalna w dół o kąt pochyłu.
    const [ax, az] = tvTilted(spec, spec.x + 1, spec.center);
    const [bx, bz] = tvTilted(spec, spec.x, spec.center);
    near(Math.atan2(bz - az, ax - bx) * (180 / Math.PI), spec.tilt, 1e-9);
    const e = tvBodyExtent(spec);
    assert.ok(e.x0 >= face - 1e-9);
  }
  // Pochył w zakresie, na nóżkach — bez.
  assert.equal(tvSpec({ mount: 'stand', tilt: 40 }, toshiba, null).tilt, TV.tilt.max);
  assert.equal(tvSpec({ mount: 'feet', tilt: 10 }, toshiba, null).tilt, 0);
});

test('bez pochyłu — jak dotąd', () => {
  const spec = tvSpec({ mount: 'stand', stand: 'ava1500', height: 1.5 }, toshiba, null);
  const S = TV_STANDS.ava1500;
  assert.equal(spec.x, S.pole.upper[1] / 2 + S.plate.t + S.rails.t + 0.074 / 2);
  assert.equal(tvTop(spec), 1.5 + 0.843 / 2);
  const wall = tvSpec({ mount: 'wall', height: 1.8 }, toshiba, null);
  assert.equal(wall.x, TV.wall + 0.074 / 2);
  assert.deepEqual(tvFootprint(wall), { x0: 0, x1: wall.x + 0.074 / 2, y0: -0.731, y1: 0.731 });
});
