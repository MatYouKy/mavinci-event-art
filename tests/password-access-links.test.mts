// Własne linki do ustawienia hasła (zaproszenia sprzedawców): adres, stan linku, maskowanie adresu — `src/lib/passwordAccess.ts`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCESS_LINK_DAYS, accessLinkStatus, maskEmail, passwordAccessLinkUrl,
} from '../src/lib/passwordAccess.ts';

test('link prowadzi na produkcję z parametrem access', () => {
  const url = new URL(passwordAccessLinkUrl('seller', 'abc_DEF-123'));
  assert.equal(url.origin, 'https://mavinci.pl');
  assert.equal(url.pathname, '/seller/set-password');
  assert.equal(url.searchParams.get('access'), 'abc_DEF-123');
  assert.equal(url.searchParams.get('token_hash'), null);
});

test('stan linku: ważny, wygasły, wykorzystany, brak', () => {
  const now = new Date('2026-12-17T12:00:00Z');
  assert.equal(accessLinkStatus({ expires_at: '2026-12-31T12:00:00Z' }, now), 'ok');
  assert.equal(accessLinkStatus({ expires_at: '2026-12-17T11:59:59Z' }, now), 'expired');
  assert.equal(accessLinkStatus({ expires_at: '2026-12-31T12:00:00Z', used_at: '2026-12-17T10:00:00Z' }, now), 'used');
  assert.equal(accessLinkStatus(null, now), 'missing');
  assert.ok(ACCESS_LINK_DAYS >= 7);
});

test('adres na stronie jest zamaskowany', () => {
  assert.equal(maskEmail('anna.mikolajczyk@zamekryn.pl'), 'an***@zamekryn.pl');
  assert.equal(maskEmail('a@b.pl'), 'a***@b.pl');
  assert.equal(maskEmail('bez-malpy'), '');
});
