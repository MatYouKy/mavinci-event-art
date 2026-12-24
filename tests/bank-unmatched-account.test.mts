// „Dlaczego bez dokumentu” — numer konta u sprzedawcy i ręczne „opłacony” (u545), `src/lib/invoices/bankUnmatchedReasons.ts`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unmatchedReasons } from '../src/lib/invoices/bankUnmatchedReasons.ts';

const tx = { status: 'missing', direction: 'debit', amount: 16.07, remaining: 16.07, currency: 'PLN' };
const google = { source: 'external', id: 'd', number: '5733460427', party: 'Google Ireland Limited', due: 51.07 };

test('faktura zbiorcza po numerze konta Google Ads', () => {
  const lines = unmatchedReasons(tx, { id: 'x', party_documents: 2, party_open: 0, account_doc: { ...google, open: 16.07, bank_paid: 35, ref: '970-187-1913' } }, 'app');
  assert.equal(lines.length, 1);
  assert.match(lines[0], /970-187-1913/);
  assert.match(lines[0], /pokrywa resztę dokumentu/);
});

test('dokument oznaczony ręcznie zamiast „wszystkie rozliczone”', () => {
  const lines = unmatchedReasons({ ...tx, amount: 35, remaining: 35 }, { id: 'x', party_documents: 2, party_open: 0, party_name: 'Google Ireland Limited',
    party_manual: { ...google, open: 51.07, manual: true, manual_paid: 51.07, bank_paid: 0 } }, 'app');
  assert.equal(lines.length, 1);
  assert.match(lines[0], /oznaczony ręcznie jako opłacony, ale bez przelewu/);
});

test('bez nowych faktów — jak dotąd', () => {
  const lines = unmatchedReasons(tx, { id: 'x', party_documents: 2, party_open: 0, party_name: 'Google Ireland Limited' }, 'app');
  assert.match(lines[0], /są już rozliczone/);
});
