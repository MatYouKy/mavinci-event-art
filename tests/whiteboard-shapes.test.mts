import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrowBetween, edgePoint, orderShapes, shapeTaskIds, taskListText } from '../src/lib/whiteboards/whiteboardShapes.ts';

const box = (id: string, x: number, y: number, type = 'rectangle') => ({ id, type, x, y, width: 100, height: 50 });

test('kolejność: poziomo od lewej, pionowo z góry', () => {
  assert.deepEqual(orderShapes([box('b', 300, 0), box('a', 0, 10), box('c', 600, 5)]).map((s) => s.id), ['a', 'b', 'c']);
  assert.deepEqual(orderShapes([box('b', 0, 400), box('a', 10, 0)]).map((s) => s.id), ['a', 'b']);
});

test('strzałka od krawędzi do krawędzi, groty wg kierunku', () => {
  const arrow = arrowBetween(box('a', 0, 0), box('b', 300, 0), 'forward');
  assert.equal(arrow.x, 108);
  assert.equal(arrow.y, 25);
  assert.equal(arrow.dx, 292 - 108);
  assert.equal(arrow.dy, 0);
  assert.equal(arrow.endArrowhead, 'arrow');
  assert.equal(arrow.startArrowhead, null);
  const both = arrowBetween(box('a', 0, 0), box('b', 300, 0), 'both');
  assert.equal(both.startArrowhead, 'arrow');
  assert.equal(arrowBetween(box('a', 0, 0), box('b', 300, 0), 'backward').endArrowhead, null);
  const p = edgePoint(box('d', 0, 0, 'diamond'), { x: 50, y: 500 });
  assert.equal(Math.round(p.y), 58);
});

test('lista zadań w kształcie', () => {
  assert.deepEqual(shapeTaskIds({ customData: { mavinciTasks: ['x', 1, 'y'] } }), ['x', 'y']);
  assert.deepEqual(shapeTaskIds({}), []);
  assert.equal(taskListText([
    { id: '1', title: 'Kupić kable', done: false, assignees: [{ id: 'e', name: 'Mateusz Kwiatkowski' }] },
    { id: '2', title: 'Rider', done: false, assignees: [] },
    { id: '3', title: 'Hotel', done: true, assignees: [{ id: 'e', name: 'Jan Nowak' }] },
  ]), '☐ Kupić kable · MK\n☐ Rider · wolne\n☑ Hotel');
});

import { alignInGroup, commonGroup } from '../src/lib/whiteboards/whiteboardShapes.ts';

test('wyrównanie w grupie do kształtu', () => {
  const diamond = { id: 'd', type: 'diamond', x: 547, y: 433, width: 153, height: 153, groupIds: ['g'] };
  const text = { id: 't', type: 'text', x: 612, y: 486, width: 45, height: 25, groupIds: ['g'] };
  assert.equal(commonGroup([diamond, text]), 'g');
  assert.equal(commonGroup([diamond, { ...text, groupIds: ['h'] }]), null);
  assert.equal(commonGroup([diamond]), null);
  const center = alignInGroup([diamond, text], 'center').get('t')!;
  assert.equal(text.x + center.dx + text.width / 2, diamond.x + diamond.width / 2);
  assert.equal(text.y + center.dy + text.height / 2, diamond.y + diamond.height / 2);
  const onlyY = alignInGroup([diamond, text], 'centerY').get('t')!;
  assert.equal(onlyY.dx, 0);
  assert.equal(alignInGroup([diamond, text], 'center').has('d'), false);
});

import { orderDecisionArrows } from '../src/lib/whiteboards/whiteboardShapes.ts';

test('wyjścia decyzji: pierwsze w prawo', () => {
  const down = { id: 'down', x: 0, y: 0, points: [[0, 0], [0, 120]] };
  const right = { id: 'right', x: 0, y: 0, points: [[0, 0], [140, 0]] };
  const left = { id: 'left', x: 0, y: 0, points: [[0, 0], [-140, 10]] };
  assert.deepEqual(orderDecisionArrows([down, right, left]).map((a) => a.id), ['right', 'down']);
});

import { cursorLabel } from '../src/lib/whiteboards/whiteboardShapes.ts';

test('podpis kursora', () => {
  assert.equal(cursorLabel('Mateusz Kwiatkowski', 'web'), 'MK');
  assert.equal(cursorLabel('Mateusz Kwiatkowski', 'mac'), 'MK (Mac)');
  assert.equal(cursorLabel('Mateusz Kwiatkowski', 'tablet'), 'MK (iOS)');
});
