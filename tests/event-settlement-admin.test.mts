// Podsumowanie eventu administratora (u499, migracja 20261215120000): administrator zatwierdza od razu z wersji roboczej,
// bez „Wyślij do zatwierdzenia”, a przy jego nazwisku nie ma ostrzeżenia o wyłączonej prowizji od sprzedaży.
// Uruchomienie: node --experimental-strip-types --test tests/event-settlement-admin.test.mts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseEventSettlement,
  settlementApprovedDirectly,
  settlementSelfApproval,
} from '../src/lib/events/settlement/eventSettlement.ts';

const raw = (extra: Record<string, unknown>) => ({ event_id: 'e1', status: 'draft', can_edit: true, can_edit_shares: true, ...extra });

test('administrator w wersji roboczej zatwierdza od razu; baza przed migracją — dotychczasowe wysłanie', () => {
  const admin = parseEventSettlement(raw({ can_approve_direct: true }));
  assert.ok(admin);
  assert.equal(admin.can_approve_direct, true);
  assert.equal(settlementSelfApproval(admin), true);

  // Braki z listy „Do uzupełnienia”: dalej administrator (przycisk zatwierdzenia nieaktywny), bez wysyłania.
  const withIssues = parseEventSettlement(raw({ can_approve_direct: false }));
  assert.ok(withIssues);
  assert.equal(settlementSelfApproval(withIssues), true);

  const oldDatabase = parseEventSettlement(raw({}));
  assert.ok(oldDatabase);
  assert.equal(oldDatabase.can_approve_direct, null);
  assert.equal(settlementSelfApproval(oldDatabase), false);
});

test('pracownik bez prawa zatwierdzania i podsumowanie wysłane — bez zatwierdzenia od razu', () => {
  const employee = parseEventSettlement(raw({ can_approve_direct: false, can_edit_shares: false }));
  assert.ok(employee);
  assert.equal(settlementSelfApproval(employee), false);

  const submitted = parseEventSettlement(raw({ status: 'submitted', can_approve_direct: false, can_edit: false }));
  assert.ok(submitted);
  assert.equal(settlementSelfApproval(submitted), false);
});

test('ostrzeżenie o prowizji: administrator oznaczony z bazy, inni pracownicy bez zmian', () => {
  const settlement = parseEventSettlement(raw({
    internal: [
      { employee_id: 'a', name: 'Właściciel', enabled: false, is_admin: true },
      { employee_id: 'b', name: 'Sprzedawca', enabled: false },
    ],
  }));
  assert.ok(settlement);
  assert.deepEqual(settlement.internal.map(item => [item.employee_id, item.is_admin]), [['a', true], ['b', false]]);
});

test('zatwierdzone od razu: ten sam czas i osoba wysłania i zatwierdzenia', () => {
  const at = '2026-12-15T11:20:00.123456+00:00';
  const direct = parseEventSettlement(raw({
    status: 'approved',
    submitted: { at, by_name: 'Administrator', note: 'Koszty potwierdzone' },
    approved: { at, by_name: 'Administrator' },
  }));
  assert.ok(direct);
  assert.equal(settlementApprovedDirectly(direct), true);

  const normal = parseEventSettlement(raw({
    status: 'approved',
    submitted: { at: '2026-12-14T09:00:00+00:00', by_name: 'Sprzedawca', note: null },
    approved: { at, by_name: 'Administrator' },
  }));
  assert.ok(normal);
  assert.equal(settlementApprovedDirectly(normal), false);
  assert.equal(settlementApprovedDirectly({ submitted: null, approved: null }), false);
});
