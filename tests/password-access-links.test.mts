// Własne linki do ustawienia hasła (zaproszenia sprzedawców): adres, stan linku, maskowanie adresu — `src/lib/passwordAccess.ts`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCESS_LINK_DAYS, ACCESS_LINK_MESSAGES, accessDeviceLabel, accessLinkStatus, maskEmail, passwordAccessLinkUrl,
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

test('link zastąpiony nowym albo unieważniony nie działa (u522)', () => {
  const now = new Date('2026-12-17T12:00:00Z');
  assert.equal(accessLinkStatus({ expires_at: '2026-12-31T12:00:00Z', revoked_at: '2026-12-17T11:00:00Z' }, now), 'revoked');
  // Hasło ustawione ma pierwszeństwo przed zastąpieniem — strona powie „Zaloguj się”.
  assert.equal(accessLinkStatus({ expires_at: '2026-12-31T12:00:00Z', used_at: '2026-12-17T10:00:00Z', revoked_at: '2026-12-17T11:00:00Z' }, now), 'used');
  assert.match(ACCESS_LINK_MESSAGES.revoked, /najnowszą wiadomość/);
});

test('urządzenie w dzienniku dostępu: system i przeglądarka, bez wersji', () => {
  assert.equal(accessDeviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1'), 'iPhone · Safari');
  assert.equal(accessDeviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'), 'Windows · Edge');
  assert.equal(accessDeviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'), 'Mac · Chrome');
  assert.equal(accessDeviceLabel('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'), 'Android · Chrome');
  assert.equal(accessDeviceLabel(''), null);
});

test('adres na stronie jest zamaskowany', () => {
  assert.equal(maskEmail('anna.mikolajczyk@zamekryn.pl'), 'an***@zamekryn.pl');
  assert.equal(maskEmail('a@b.pl'), 'a***@b.pl');
  assert.equal(maskEmail('bez-malpy'), '');
});
