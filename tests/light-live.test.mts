// Światła na żywo z Mavinci LIVE (src/lib/CRM/visualizations/visualizationLive.ts).
// Uruchomienie: node --experimental-strip-types --test tests/light-live.test.mts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveCellIndex, mixLiveCells, parseLiveLooks, withLiveLooks } from '../src/lib/CRM/visualizations/visualizationLive.ts';

test('odczyt wiadomości look odrzuca niepoprawne wpisy', () => {
  const parsed = parseLiveLooks({ t: 5, items: {
    a: { l: 150, c: '#FF0000' },
    b: { l: 40, c: '#00ff00', a: [30, -90], px: [[100, '#ffa046'], [0, '#ffa046']], b: [50, '#0000ff'] },
    c: { l: 10, c: 'zielony' },
    d: 'x',
  } });
  assert.deepEqual(parsed, { at: 5, items: {
    a: { l: 100, c: '#ff0000' },
    b: { l: 40, c: '#00ff00', a: [30, -90], px: [[100, '#ffa046'], [0, '#ffa046']], b: [50, '#0000ff'] },
  } });
  assert.equal(parseLiveLooks(null), null);
});

test('na żywo każde urządzenie słucha tylko Mavinci LIVE', () => {
  const items = [
    { id: 'a', kind: 'fixture', name: 'PAR', equipmentId: null, x: 0, y: 0, z: 0, rotation: 0, tilt: 0, params: { type: 'par', light_color: '#ffffff' } },
    { id: 'b', kind: 'fixture', name: 'Głowa', equipmentId: null, x: 0, y: 0, z: 0, rotation: 0, tilt: 0, params: { type: 'moving_head' } },
    { id: 's', kind: 'stage', name: 'Scena', equipmentId: null, x: 0, y: 0, z: 0, rotation: 0, tilt: 0, params: {} },
  ];
  const out = withLiveLooks(items as never, { a: { l: 0, c: '#ff0000' }, b: { l: 80, c: '#0000ff', a: [60, 45] }, s: { l: 100, c: '#ffffff' } });
  assert.deepEqual(out[0].params, { type: 'par', light_color: '#ff0000', light_on: false, light_level: 0 });
  assert.deepEqual(out[1].params, { type: 'moving_head', light_on: true, light_color: '#0000ff', light_level: 80, aim_tilt: 60, aim_pan: 45 });
  assert.equal(out[2], items[2]);
  const waiting = withLiveLooks(items as never, null);
  assert.deepEqual(waiting.map((item) => item.params.light_on), [false, false, undefined]);
});

test('komórki lampy: kolejność, Portman P1 i mieszanie odcinków', () => {
  assert.deepEqual([0, 1, 6].map((j) => liveCellIndex(j, 7, 7, true)), [6, 0, 5]);
  assert.deepEqual([0, 5, 17].map((j) => liveCellIndex(j, 18, 18)), [0, 5, 17]);
  assert.deepEqual([0, 1, 2].map((j) => liveCellIndex(j, 3, 6)), [0, 2, 4]);
  assert.deepEqual(mixLiveCells([[100, '#ff0000'], [0, '#0000ff']]), [100, '#ff0000']);
  assert.deepEqual(mixLiveCells([[50, '#ff0000'], [50, '#0000ff']]), [50, '#800080']);
});

test('wiązka z Light Desk: kąt z zoomu i gobo (otwarte usuwa gobo sceny)', () => {
  const parsed = parseLiveLooks({ t: 1, items: { a: { l: 50, c: '#ffffff', z: 200, g: ['gwiazda', 30] }, b: { l: 50, c: '#ffffff', g: [5, 0] } } });
  assert.deepEqual(parsed?.items.a, { l: 50, c: '#ffffff', z: 90, g: ['gwiazda', 30] });
  assert.deepEqual(parsed?.items.b, { l: 50, c: '#ffffff' });
  const items = [{ id: 'a', kind: 'fixture', name: 'Głowa', equipmentId: null, x: 0, y: 0, z: 0, rotation: 0, tilt: 0, params: { type: 'moving_head', gobo: 'kropki', gobo_invert: true } }];
  const withGobo = withLiveLooks(items as never, { a: { l: 50, c: '#ffffff', z: 12, g: ['gwiazda', 30] } });
  assert.equal(withGobo[0].params.beam, 12);
  assert.equal(withGobo[0].params.gobo, 'gwiazda');
  assert.equal(withGobo[0].params.gobo_angle, 30);
  assert.equal(withGobo[0].params.gobo_invert, undefined);
  const open = withLiveLooks(items as never, { a: { l: 50, c: '#ffffff', g: ['', 0] } });
  assert.equal(open[0].params.gobo, undefined);
  const untouched = withLiveLooks(items as never, { a: { l: 50, c: '#ffffff' } });
  assert.equal(untouched[0].params.gobo, 'kropki');
});
