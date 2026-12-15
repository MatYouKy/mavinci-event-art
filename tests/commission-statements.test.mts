// Rozliczenia prowizji (src/lib/CRM/events/commissionStatements.ts, migracja 20261215100000): wyliczenie kwoty dla osoby
// (te same liczby co save_commission_statement w bazie), okresy listy i walidacja żądania zapisu.
// Uruchomienie: node --experimental-strip-types --test tests/commission-statements.test.mts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_COMMISSION_STATEMENT_RATES as rates,
  commissionPeriodRange,
  commissionStatementBreakdown,
  commissionStatementParams,
  commissionsWord,
  defaultStatementReference,
  inCommissionPeriod,
  parseStatementRate,
  statementPeriodLabel,
  warsawDay,
} from '../src/lib/CRM/events/commissionStatements.ts';

test('z wynagrodzeniem: nasze netto = brutto, szacunek netto na konto i koszt firmy (jak w bazie)', () => {
  const b = commissionStatementBreakdown(84580, 'payroll', rates);
  assert.equal(b.grossCents, 84580);
  assert.equal(b.employeeSocialCents, 11596); // 13,71%
  assert.equal(b.healthCents, 6569); // 9% od 729,84
  assert.equal(b.pitCents, 8800); // 12% od 729,84 = 87,58 → 88 zł
  assert.equal(b.payoutCents, 57615);
  assert.equal(b.employerSocialCents, 17322);
  assert.equal(b.employerCostCents, 101902);
});

test('gotówka z zysku: CIT, dywidenda, podatek od dywidendy, reszta na rękę', () => {
  const b = commissionStatementBreakdown(100000, 'cash_dividend', rates);
  assert.deepEqual([b.citCents, b.dividendTaxCents, b.payoutCents], [19000, 15390, 65610]);
  const small = commissionStatementBreakdown(5000, 'cash_dividend', rates, { citRate: 9, dividendRate: 19 });
  assert.deepEqual([small.citCents, small.dividendTaxCents, small.payoutCents, small.citRate], [450, 865, 3685, 9]);
});

test('faktura i inny sposób: kwota bez potrąceń', () => {
  assert.equal(commissionStatementBreakdown(12345, 'invoice', rates).payoutCents, 12345);
  assert.equal(commissionStatementBreakdown(-5, 'other', rates).payoutCents, 0);
});

test('stawka z pola', () => {
  assert.equal(parseStatementRate('19'), 19);
  assert.equal(parseStatementRate('12,5'), 12.5);
  assert.equal(parseStatementRate('9%'), 9);
  assert.equal(parseStatementRate('100'), null);
  assert.equal(parseStatementRate('1,234'), null);
});

test('okresy: miesiąc, do dnia, wszystkie; dzień eventu w czasie polskim', () => {
  assert.deepEqual(commissionPeriodRange({ kind: 'month', month: '2026-02' }), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(commissionPeriodRange({ kind: 'until', date: '2026-12-15' }), { from: null, to: '2026-12-15' });
  assert.equal(warsawDay('2026-11-12T23:30:00+00:00'), '2026-11-13');
  assert.equal(inCommissionPeriod('2026-11-13', { kind: 'month', month: '2026-11' }), true);
  assert.equal(inCommissionPeriod('2026-12-01', { kind: 'month', month: '2026-11' }), false);
  assert.equal(inCommissionPeriod(null, { kind: 'until', date: '2026-12-15' }), false);
  assert.equal(inCommissionPeriod(null, { kind: 'all' }), true);
  assert.equal(defaultStatementReference({ kind: 'month', month: '2026-11' }, '2026-12-15'), 'Prowizje 11/2026');
  assert.equal(statementPeriodLabel('2026-11-01', '2026-11-30'), 'listopad 2026');
  assert.equal(statementPeriodLabel(null, '2026-12-15'), 'do 15.12.2026');
  assert.deepEqual([1, 2, 5, 12, 22, 25].map(commissionsWord), ['prowizja', 'prowizje', 'prowizji', 'prowizji', 'prowizje', 'prowizji']);
});

test('walidacja żądania zapisu', () => {
  const body = {
    statementId: '11111111-1111-4111-8111-111111111111', accountType: 'employee', accountId: '22222222-2222-4222-8222-222222222222',
    commissionIds: ['33333333-3333-4333-8333-333333333333'], method: 'payroll', paymentDate: '2026-12-01', expectedAmount: 105,
  };
  const ok = commissionStatementParams(body);
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.params.p_cit_rate, null);
  assert.equal(commissionStatementParams({ ...body, method: 'payroll', accountType: 'contact' }).ok, false);
  assert.equal(commissionStatementParams({ ...body, paymentDate: '2999-01-01' }).ok, false);
  assert.equal(commissionStatementParams({ ...body, method: 'cash_dividend', citRate: 100 }).ok, false);
  assert.equal(commissionStatementParams({ ...body, commissionIds: [] }).ok, false);
  const forced = commissionStatementParams({ ...body, accountId: 'x' }, { type: 'partner', id: '44444444-4444-4444-8444-444444444444' });
  assert.equal(forced.ok, false); // wynagrodzenie tylko dla pracownika
});
