// Podpowiedzi kont i miejsc (u504): wzmianka „@…” wpisywana w opisie posta, wstawienie wybranego konta, liczba obserwujących.
// Uruchomienie: node --experimental-strip-types --test tests/social-suggest.test.mts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  socialFollowers, socialInsertMention, socialMentionAt, socialPlaceKey, socialPlaceNeedsPage, socialUnknownAccountText,
} from '../src/lib/social/socialShared.ts';

test('wzmianka przed kursorem', () => {
  assert.deepEqual(socialMentionAt('Super @Ho', 9), { start: 6, query: 'ho' });
  assert.deepEqual(socialMentionAt('@', 1), { start: 0, query: '' });
  assert.deepEqual(socialMentionAt('(@ab', 4), { start: 1, query: 'ab' });
  assert.deepEqual(socialMentionAt('Gala @hotel.x', 13), { start: 5, query: 'hotel.x' });
  assert.equal(socialMentionAt('mail a@b', 8), null, 'adres e-mail to nie wzmianka');
  assert.equal(socialMentionAt('@@x', 3), null);
  assert.equal(socialMentionAt('x @kon to', 7), null, 'kursor za odstępem');
  assert.equal(socialMentionAt('@ab cd', 6), null);
});

test('wstawienie konta w miejsce wpisywanej wzmianki', () => {
  assert.deepEqual(socialInsertMention('Super @ho', 9, 'hotelx'), { text: 'Super @hotelx ', cursor: 14 });
  assert.deepEqual(socialInsertMention('Super @ho dzięki', 9, 'hotelx'), { text: 'Super @hotelx dzięki', cursor: 14 });
  assert.deepEqual(socialInsertMention('x @konto', 6, 'kontox'), { text: 'x @kontox ', cursor: 10 }, 'kursor w środku nazwy');
  assert.deepEqual(socialInsertMention('brak', 4, 'x'), { text: 'brak', cursor: 4 });
});

test('liczba obserwujących', () => {
  assert.equal(socialFollowers(842), '842 obserwujących');
  assert.equal(socialFollowers(9999), '9999 obserwujących');
  assert.equal(socialFollowers(12345), '12,3 tys. obserwujących');
  assert.equal(socialFollowers(999_999), '1 mln obserwujących');
  assert.equal(socialFollowers(1_234_567), '1,2 mln obserwujących');
  assert.equal(socialFollowers(null), '');
});

// u576: lokalizacje z CRM bez strony na Facebooku — klucz podpowiedzi i formularz strony; nieznane konto.
test('lokalizacja z CRM bez strony na Facebooku', () => {
  assert.equal(socialPlaceNeedsPage({ pageId: '' }), true);
  assert.equal(socialPlaceNeedsPage({ pageId: 'https://facebook.com/hotelx' }), true, 'link przed zapisem to nie ID');
  assert.equal(socialPlaceNeedsPage({ pageId: '1234' }), true);
  assert.equal(socialPlaceNeedsPage({ pageId: '109876543210987' }), false);
  assert.equal(socialPlaceKey({ pageId: '109876543210987', locationId: 'a', name: 'X' }), '109876543210987');
  assert.equal(socialPlaceKey({ pageId: '', locationId: '6caf603d-8798-48d7-9822-e44318fbd2ea', name: 'X' }), 'crm:6caf603d-8798-48d7-9822-e44318fbd2ea');
  assert.equal(socialPlaceKey({ pageId: '', locationId: null, name: 'Sala' }), 'crm:Sala');
  assert.match(socialUnknownAccountText('przysta'), /^@przysta — /);
});
