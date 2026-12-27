import { test } from 'node:test';
import assert from 'node:assert/strict';
import { whiteboardMerge, whiteboardSelectionText } from '../src/lib/whiteboards/whiteboardShared.ts';

const el = (id: string, version: number, versionNonce = 1, extra: Record<string, unknown> = {}) => ({ id, version, versionNonce, ...extra });

test('scalanie: nowsza wersja wygrywa, starsza nie nadpisuje, nowe na końcu', () => {
  const local = [el('a', 2), el('b', 1)];
  const { elements, changed } = whiteboardMerge(local, [el('a', 1, 0, { x: 9 }), el('b', 3, 1, { isDeleted: true }), el('c', 1)]);
  assert.equal(changed, true);
  assert.deepEqual(elements.map((e) => [e.id, e.version]), [['a', 2], ['b', 3], ['c', 1]]);
});

test('scalanie: równa wersja — mniejszy versionNonce; brak zmian — changed false', () => {
  assert.equal(whiteboardMerge([el('a', 2, 5)], [el('a', 2, 3)]).elements[0].versionNonce, 3);
  assert.equal(whiteboardMerge([el('a', 2, 3)], [el('a', 2, 5)]).changed, false);
});

test('tekst zaznaczenia: tekst w kształcie i samodzielny, bez usuniętych', () => {
  const elements = [
    el('r', 1, 1, { type: 'rectangle' }),
    el('t1', 1, 1, { type: 'text', containerId: 'r', originalText: 'Zamówić kratownice' }),
    el('t2', 1, 1, { type: 'text', text: 'Rider' }),
    el('t3', 1, 1, { type: 'text', text: 'usunięte', isDeleted: true }),
  ];
  assert.equal(whiteboardSelectionText(elements, ['r', 't2', 't3']), 'Zamówić kratownice\nRider');
});
