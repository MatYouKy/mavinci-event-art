import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WHITEBOARD_INDEX_MAX, whiteboardIndexValid, whiteboardMerge, whiteboardOrder, whiteboardSanitizeElement, whiteboardSelectionText } from '../src/lib/whiteboards/whiteboardShared.ts';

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

test('kolejność (u573): scalanie układa po index, a nie po miejscu w lokalnej tablicy', () => {
  // U nas „b” stoi przed „a”, ale zdalnie „b” przeniesiono na wierzch (index a2) — wynik ma odpowiadać indeksom.
  const local = [el('b', 1, 1, { index: 'a0' }), el('a', 1, 1, { index: 'a1' }), el('c', 1, 1, { index: 'a3' })];
  const { elements } = whiteboardMerge(local, [el('b', 2, 1, { index: 'a2' })]);
  assert.deepEqual(elements.map((e) => e.id), ['a', 'b', 'c']);
});

test('kolejność (u573): porównanie bajtowe (cyfry < wielkie < małe), element bez klucza zostaje za poprzednim', () => {
  const ordered = whiteboardOrder([el('x', 1, 1, { index: 'a1' }), el('y', 1), el('z', 1, 1, { index: 'a0V' }), el('w', 1, 1, { index: 'a0' })]);
  assert.deepEqual(ordered.map((e) => e.id), ['w', 'z', 'x', 'y']);
});

test('klucz kolejności (u573): za długi albo z obcymi znakami jest odrzucany przy scalaniu', () => {
  const long = 'a9' + 'z'.repeat(445);
  assert.equal(whiteboardIndexValid(long), false);
  assert.equal(whiteboardIndexValid('a9' + 'z'.repeat(WHITEBOARD_INDEX_MAX - 2)), true);
  assert.equal(whiteboardIndexValid('a-1'), false);
  const clean = whiteboardSanitizeElement(el('d', 5, 1, { index: long, x: 3 }));
  assert.equal('index' in clean, false);
  assert.equal(clean.x, 3);
  const ok = el('e', 1, 1, { index: 'a1' });
  assert.equal(whiteboardSanitizeElement(ok), ok);
  const { elements } = whiteboardMerge([el('d', 1, 1, { index: 'a1' })], [el('d', 6, 1, { index: long })]);
  assert.equal(elements[0].version, 6);
  assert.equal('index' in elements[0], false);
});
