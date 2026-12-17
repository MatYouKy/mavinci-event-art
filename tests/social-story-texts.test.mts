// Napisy na relacji (u508): normalizacja napisów z żądania i z bazy (limity, położenie, wielkość, kolor, tło, font),
// kontrast tekstu na tle w kolorze napisu i nowy napis w kreatorze.
// Uruchomienie: node --experimental-strip-types --test tests/social-story-texts.test.mts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SOCIAL_STORY_TEXT_LIMITS, newSocialStoryText, normalizeSocialStoryTexts, socialStoryTextContrast,
} from '../src/lib/social/socialShared.ts';

test('brak napisów i błędne dane — pusta lista', () => {
  assert.deepEqual(normalizeSocialStoryTexts(undefined), []);
  assert.deepEqual(normalizeSocialStoryTexts('[]'), []);
  assert.deepEqual(normalizeSocialStoryTexts({ text: 'x' }), []);
  assert.deepEqual(normalizeSocialStoryTexts([null, 3, 'tekst', { text: '   ' }, { text: '\n\n' }]), []);
});

test('pełny napis zostaje bez zmian', () => {
  const item = { id: 't1', text: 'Meyer Sound\nna scenie', x: 0.25, y: 0.8, size: 96, color: '#d3bb73', background: 'box', font: 'caption' };
  assert.deepEqual(normalizeSocialStoryTexts([item]), [item]);
});

test('wartości spoza zakresu — przycięte, braki — domyślne', () => {
  const [item] = normalizeSocialStoryTexts([{ text: 'A', x: -2, y: 7, size: 999, color: 'red', background: 'neon', font: 'script' }]);
  assert.deepEqual(item, { id: 't1', text: 'A', x: 0, y: 1, size: SOCIAL_STORY_TEXT_LIMITS.maxSize, color: '#ffffff', background: 'none', font: 'title' });
  const [small] = normalizeSocialStoryTexts([{ text: 'B', x: 'abc', size: 3, color: '#ABCDEF' }]);
  assert.equal(small.x, 0.5);
  assert.equal(small.y, 0.5);
  assert.equal(small.size, SOCIAL_STORY_TEXT_LIMITS.minSize);
  assert.equal(small.color, '#abcdef');
  const [rounded] = normalizeSocialStoryTexts([{ text: 'C', x: 0.123456, y: 0.98765, size: 77.6 }]);
  assert.equal(rounded.x, 0.1235);
  assert.equal(rounded.y, 0.9877);
  assert.equal(rounded.size, 78);
});

test('tekst: spacje, linie i długość', () => {
  const [item] = normalizeSocialStoryTexts([{ text: '  Gala   2026 \r\n\r\n  dziś  \n' }]);
  assert.equal(item.text, 'Gala 2026\n\ndziś');
  const [lines] = normalizeSocialStoryTexts([{ text: '1\n2\n3\n4\n5\n6' }]);
  assert.equal(lines.text, '1\n2\n3\n4');
  const [long] = normalizeSocialStoryTexts([{ text: 'x'.repeat(500) }]);
  assert.equal(long.text.length, SOCIAL_STORY_TEXT_LIMITS.length);
});

test('najwyżej 6 napisów, unikalne i bezpieczne identyfikatory', () => {
  const many = Array.from({ length: 9 }, (_, index) => ({ id: 'same', text: `N${index}` }));
  const result = normalizeSocialStoryTexts(many);
  assert.equal(result.length, SOCIAL_STORY_TEXT_LIMITS.count);
  assert.equal(new Set(result.map((item) => item.id)).size, result.length);
  const [odd] = normalizeSocialStoryTexts([{ id: '<script>"x"', text: 'D' }]);
  assert.equal(odd.id, 'scriptx');
});

test('kontrast tekstu na tle w kolorze napisu', () => {
  assert.equal(socialStoryTextContrast('#ffffff'), '#111111');
  assert.equal(socialStoryTextContrast('#ffd60a'), '#111111');
  assert.equal(socialStoryTextContrast('#111111'), '#ffffff');
  assert.equal(socialStoryTextContrast('#0a84ff'), '#ffffff');
  assert.equal(socialStoryTextContrast('zły'), '#111111');
});

test('nowy napis: kolejny numer, niżej od poprzednich, poprawny po normalizacji', () => {
  const first = newSocialStoryText([]);
  assert.equal(first.id, 't1');
  assert.equal(first.y, 0.5);
  const second = newSocialStoryText([first, { ...first, id: 't2' }]);
  assert.equal(second.id, 't3');
  assert.ok(second.y > first.y);
  assert.deepEqual(normalizeSocialStoryTexts([second]), [second]);
});
