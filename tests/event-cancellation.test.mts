import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cancellationFormError, parseCancellationFee, parseEventCancellation } from '../src/lib/events/cancellation/eventCancellation.ts';
import { emptySiteVisit, openBlockers, parseSiteVisit, siteVisitPayload, siteVisitPhotoPath } from '../src/lib/events/siteVisit/eventSiteVisit.ts';

test('anulowanie: odczyt podglądu bez kwot i zapisu z decyzją', () => {
  const preview = parseEventCancellation({
    event_id: 'e1', status: 'offer_accepted', cancelled: false, can_cancel: true, can_decide_fee: false,
    preview: { team: [{ employee_id: 'p1', name: 'Technik E', status: 'accepted' }], vehicles: [{ name: 'Iveco', registration: 'WE 1', driver: 'D' }],
      subcontractors: [{ company: 'Fajerwerki', phone: '600' }], equipment_out: true, deposit_paid: null, milestones_open: 1, phase_assignments: 2 },
  });
  assert.equal(preview.can_cancel, true);
  assert.equal(preview.preview?.team[0].name, 'Technik E');
  assert.equal(preview.preview?.deposit_paid, null);
  assert.equal(preview.preview?.equipment_out, true);
  assert.equal(preview.record, null);

  const done = parseEventCancellation({
    event_id: 'e1', status: 'cancelled', cancelled: true, can_restore: true,
    record: { reason_code: 'nieznany', reason: 'Klient zrezygnował', fee_mode: 'fee', fee_net: '1500.00', fee_decided: true, released: {}, cancelled_at: '2026-12-27T10:00:00Z' },
  });
  assert.equal(done.record?.reason_code, 'other');
  assert.equal(done.record?.fee_net, 1500);
  assert.deepEqual(done.record?.released.team, []);
});

test('anulowanie: walidacja formularza i kwota netto', () => {
  assert.equal(cancellationFormError({ reasonCode: '', reason: 'Klient rezygnuje', feeMode: 'none', feeNet: '', canDecideFee: true }), 'Wybierz powód anulowania.');
  assert.match(cancellationFormError({ reasonCode: 'other', reason: 'ab', feeMode: 'none', feeNet: '', canDecideFee: true }) ?? '', /co najmniej 5/);
  assert.match(cancellationFormError({ reasonCode: 'other', reason: 'Klient rezygnuje', feeMode: 'fee', feeNet: '0', canDecideFee: true }) ?? '', /netto/);
  // Bez obszaru „kwoty” decyzja o kosztach nie jest wymagana.
  assert.equal(cancellationFormError({ reasonCode: 'other', reason: 'Klient rezygnuje', feeMode: 'fee', feeNet: '', canDecideFee: false }), null);
  assert.equal(parseCancellationFee('1 500,555'), 1500.56);
  assert.equal(parseCancellationFee('-5'), null);
  assert.equal(parseCancellationFee(''), null);
});

test('wizja lokalna: zapis bez pustych wymiarów i problemów, ścieżka zdjęcia w folderze wydarzenia', () => {
  const draft = emptySiteVisit('emp');
  draft.dimensions[0].value = '20 × 12 m';
  draft.problems = [{ id: 'a', text: '  Winda do 500 kg ', severity: 'blocker', resolved: false }, { id: 'b', text: ' ', severity: 'info', resolved: false }];
  draft.key_info = '   ';
  const payload = siteVisitPayload('ev1', draft);
  assert.deepEqual(payload.dimensions, [{ label: 'Sala (dł. × szer.)', value: '20 × 12 m' }]);
  assert.deepEqual(payload.problems.map((p) => p.text), ['Winda do 500 kg']);
  assert.equal(payload.key_info, null);
  assert.match(siteVisitPhotoPath('ev1', 'v1', 'Zdjęcie sali ź.jpg'), /^ev1\/site-visit\/v1\/\d+-[a-z0-9]+-Zdjecie-sali-z\.jpg$/);
});

test('wizja lokalna: odczyt i otwarte problemy blokujące', () => {
  const visit = parseSiteVisit({ id: 'v', event_id: 'e', problems: [
    { id: '1', text: 'A', severity: 'blocker' }, { id: '2', text: 'B', severity: 'blocker', resolved: true }, { id: '3', text: 'C', severity: 'dziwne' },
  ], dimensions: [{ label: 'Scena', value: '6 × 4 m' }], photos: [{ path: 'e/site-visit/v/a.jpg' }] });
  assert.equal(visit.problems[2].severity, 'warning');
  assert.deepEqual(openBlockers([visit]).map((p) => p.text), ['A']);
  assert.equal(visit.photos[0].caption, null);
});
