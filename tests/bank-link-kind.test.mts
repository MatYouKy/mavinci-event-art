// Rodzaj powiązania płatności z dokumentem — `src/lib/invoices/bankLinkKind.ts` (u545).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bankLinkExplanation } from '../src/lib/invoices/bankLinkKind.ts';

test('dokument zbiorczy: faktura Google Ads 51,07 = 35,00 + 16,07', () => {
  const e = bankLinkExplanation({
    transaction: { id: 't2', amount: -16.07, allocated: 16.07 },
    allocations: [{ key: 'external:g', number: '5733460427', amount: 16.07 }],
    document: { key: 'external:g', number: '5733460427', due: 51.07, manualPaid: 0 },
    payments: [{ transactionId: 't2', date: '2026-11-01', amount: 16.07 }, { transactionId: 't1', date: '2026-10-13', amount: 35 }],
    method: 'ręcznie',
  });
  assert.equal(e.kind, 'document');
  assert.match(e.lines[0], /35,00\szł \(13\.10\.2026\) \+ 16,07\szł \(01\.11\.2026\) = 51,07\szł \(100%\)/);
});

test('płatność zbiorcza: Allegro 179,85 = 109,90 + 69,95; po pierwszym — częściowo', () => {
  const both = bankLinkExplanation({
    transaction: { id: 't', amount: -179.85 },
    allocations: [{ key: 'ksef:a', number: 'FV 45622/2026', amount: 109.9 }, { key: 'ksef:b', number: 'FS/2026/11/0793', amount: 69.95 }],
    document: { key: 'ksef:a', number: 'FV 45622/2026', due: 109.9 },
    payments: [{ transactionId: 't', date: '2026-11-08', amount: 109.9 }],
  });
  assert.equal(both.kind, 'payment');
  assert.match(both.lines[0], /= 179,85\szł\.$/);
  const first = bankLinkExplanation({
    transaction: { id: 't', amount: -179.85 },
    allocations: [{ key: 'ksef:a', number: 'FV 45622/2026', amount: 109.9 }],
    document: { key: 'ksef:a', number: 'FV 45622/2026', due: 109.9 },
    payments: [{ transactionId: 't', date: '2026-11-08', amount: 109.9 }],
  });
  assert.equal(first.kind, 'partial');
  assert.match(first.summary, /zostało 69,95\szł/);
});

test('1 do 1', () => {
  const e = bankLinkExplanation({
    transaction: { id: 't', amount: -11.73 },
    allocations: [{ key: 'external:s', number: '5707951191', amount: 11.73 }],
    document: { key: 'external:s', number: '5707951191', due: 11.73 },
    payments: [{ transactionId: 't', date: '2026-10-01', amount: 11.73 }],
  });
  assert.equal(e.kind, 'single');
});
