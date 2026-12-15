// Nadawca w skrzynce wspólnej (u500): „Imię Nazwisko | nazwa skrzynki” <biuro@…>; kopie funkcji w send-email i send-offer-email.
// Uruchomienie: node --experimental-strip-types --test tests/mail-sender-name.test.mts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mailboxSenderName } from '../src/lib/CRM/messages/mailSenderName.ts';

const shared = { account_type: 'shared', from_name: 'MAVINCI' };
const person = { name: 'Mariusz', surname: 'Jegliński' };

test('skrzynka wspólna: osoba, która pisze, i nazwa skrzynki', () => {
  assert.equal(mailboxSenderName(shared, person), 'Mariusz Jegliński | MAVINCI');
  assert.equal(mailboxSenderName({ account_type: 'shared', from_name: '' }, person), 'Mariusz Jegliński');
  assert.equal(mailboxSenderName({ account_type: 'shared', from_name: 'mariusz jegliński' }, person), 'Mariusz Jegliński');
  // Znaki, które psułyby nagłówek „From” („"Nazwa" <adres>”), znikają.
  assert.equal(mailboxSenderName({ account_type: 'shared', from_name: 'Biuro "Mavinci"\r\n<x>' }, { name: 'Ola', surname: null }), 'Ola | Biuro Mavinci x');
  assert.ok(mailboxSenderName({ account_type: 'shared', from_name: 'M'.repeat(200) }, person).length <= 120);
});

test('skrzynka osobista, systemowa i wysyłka serwera — nazwa skrzynki jak dotąd', () => {
  assert.equal(mailboxSenderName({ account_type: 'personal', from_name: 'Mariusz z Mavinci' }, person), 'Mariusz z Mavinci');
  assert.equal(mailboxSenderName({ account_type: 'system', from_name: 'MAVINCI' }, person), 'MAVINCI');
  assert.equal(mailboxSenderName(shared, null), 'MAVINCI');
  assert.equal(mailboxSenderName(shared, { name: ' ', surname: null }), 'MAVINCI');
  assert.equal(mailboxSenderName({ account_type: 'personal', from_name: null }, person), '');
});

test('kopie w funkcjach wysyłki są identyczne z src/lib/CRM/messages/mailSenderName.ts', () => {
  const source = readFileSync(new URL('../src/lib/CRM/messages/mailSenderName.ts', import.meta.url), 'utf8');
  const canonical = source.slice(source.indexOf('export function mailboxSenderName(')).replace('export function', 'function').trimEnd();
  for (const path of ['../supabase/functions/send-email/index.ts', '../supabase/functions/send-offer-email/index.ts']) {
    const code = readFileSync(new URL(path, import.meta.url), 'utf8');
    const start = code.indexOf('function mailboxSenderName(');
    const end = code.indexOf('// mailboxSenderName — koniec kopii');
    assert.ok(start > 0 && end > start, `${path}: brak kopii`);
    assert.equal(code.slice(start, end).trimEnd(), canonical, `${path}: kopia różni się od wzoru`);
    assert.match(code, /fromName: mailboxSenderName\(/, `${path}: nadawca nie korzysta z kopii`);
  }
});
