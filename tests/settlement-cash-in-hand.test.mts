// Gotówka na rękę z pozycji „Ekipa” (gotówka z zysku) — `src/lib/events/settlement/eventSettlement.ts` (u543).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  settlementCashInHandTotal,
  settlementCashTwice,
  settlementCrewCashPayout,
  settlementCrewLineNote,
} from '../src/lib/events/settlement/eventSettlement.ts';

const OLD = 'Pensja 6 000,00 zł / mies. gotówką z zysku → koszt firmy 9 144,95 zł / mies. ÷ 160 h (grudzień 2026) = 57,16 zł/h (z CIT 19% i podatkiem od dywidendy 19%) · 20 h × 57,16 zł/h = 1 143,20 zł';

test('starsza notatka: pensja ÷ wymiar × godziny', () => {
  assert.equal(settlementCrewCashPayout(OLD)?.total, 750);
});

test('nowa notatka dopisuje „na rękę gotówką” (stawka, ryczałt, profil z Personelu)', () => {
  const rate = settlementCrewLineNote('Stawka 40,00 zł/h gotówką z zysku → koszt firmy 60,97 zł/h', { hourly_cost: 60.97, fixed_cost: null }, 8);
  assert.match(rate, /na rękę gotówką: 8 h × 40,00\szł\/h = 320,00\szł$/);
  assert.equal(settlementCrewCashPayout(rate + '\nwłasna notatka')?.total, 320);
  const fixed = settlementCrewLineNote('Ryczałt 500,00 zł gotówką z zysku → koszt firmy 762,08 zł', { hourly_cost: null, fixed_cost: 762.08 }, null);
  assert.equal(settlementCrewCashPayout(fixed)?.total, 500);
  const profile = 'Pensja 6 000,00 zł netto / mies. · inna forma · wypłata z zysku (gotówka) → koszt firmy 9 144,95 zł / mies. ÷ 160 h (grudzień 2026) = 57,16 zł/h';
  assert.equal(settlementCrewCashPayout(settlementCrewLineNote(profile, { hourly_cost: 57.16, fixed_cost: null }, 7.5))?.total, 281.25);
});

test('umowa — bez gotówki; suma i podatek liczony dwa razy', () => {
  assert.equal(settlementCrewCashPayout('Umowa w Personelu (UoP): koszt firmy 50,00 zł/h · 8 h × 50,00 zł/h = 400,00 zł'), null);
  const base = { kind: 'cost' as const, included: true };
  const lines = [
    { ...base, note: OLD, cash_payout: true, net_amount: 1143.2 },
    { ...base, note: '', cash_payout: true, net_amount: 300 },
    { ...base, note: '', cash_payout: false, net_amount: 900 },
    { ...base, included: false, note: '', cash_payout: true, net_amount: 50 },
  ];
  assert.deepEqual(settlementCashInHandTotal(lines as never), { total: 1050, count: 2 });
  assert.equal(settlementCashTwice(lines[0] as never), true);
  assert.equal(settlementCashTwice(lines[1] as never), false);
});
