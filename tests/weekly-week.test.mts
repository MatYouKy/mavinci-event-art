import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, goalProgress, isoWeek, weekStart } from '../src/lib/weekly/weeklyShared.ts';

test('tydzień: poniedziałek, numer ISO, dodawanie dni', () => {
  assert.equal(weekStart('2026-12-26'), '2026-12-21'); // sobota → poniedziałek
  assert.equal(weekStart('2026-12-28'), '2026-12-28'); // poniedziałek
  assert.equal(weekStart('2027-01-03'), '2026-12-28'); // niedziela
  assert.equal(isoWeek('2026-12-28'), 53);
  assert.equal(isoWeek('2027-01-04'), 1);
  assert.equal(addDays('2026-12-28', 7), '2027-01-04');
});

test('postęp celu', () => {
  const step = (done: boolean) => ({ done }) as never;
  assert.equal(goalProgress({ status: 'active', steps: [] }), 0);
  assert.equal(goalProgress({ status: 'active', steps: [step(true), step(false), step(true)] }), 67);
  assert.equal(goalProgress({ status: 'done', steps: [step(false)] }), 100);
});
