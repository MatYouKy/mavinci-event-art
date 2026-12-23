// Kopiowanie kalkulacji do innego eventu albo zapytania (src/lib/CRM/calculations/calculationCopyTargets.ts).
// Uruchomienie: node --experimental-strip-types --test tests/calculation-copy.test.mts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  copiedCalculation,
  copyDate,
  copyFailureMessage,
  copyIlike,
  copySearchText,
  copySuccessMessage,
  copyTargetFilter,
  copyTargetList,
} from '../src/lib/CRM/calculations/calculationCopyTargets.ts';

const E1 = 'e0000000-0000-4000-8000-000000000001';
const E2 = 'e0000000-0000-4000-8000-000000000002';
const I1 = '10000000-0000-4000-8000-000000000001';
const I2 = '10000000-0000-4000-8000-000000000002';
const C1 = 'c0000000-0000-4000-8000-000000000001';
const labels = {
  titleLabel: (value: string) => value.replace(/^Zapytanie:\s*/i, ''),
  stageLabel: (value: string) => ({ new: 'Nowe zapytanie', proposal: 'Oferta wysłana' } as Record<string, string>)[value] ?? value,
  statusLabel: (value: string) => ({ settled: 'Rozliczone', offer_accepted: 'Oferta zaakceptowana' } as Record<string, string>)[value] ?? value,
};

test('tekst wyszukiwania bez znaków filtra PostgREST', () => {
  assert.equal(copySearchText('  Wesele (Kraków),  100%_osób "VIP"\\ '), 'Wesele Kraków 100 osób VIP');
  assert.equal(copySearchText(null), '');
  assert.equal(copySearchText('a'.repeat(120)).length, 80);
  assert.equal(copyIlike('name', 'Hotel Gołębiewski'), 'name.ilike."%Hotel Gołębiewski%"');
  assert.equal(copyTargetFilter('event'), 'event');
  assert.equal(copyTargetFilter('inquiry'), 'inquiry');
  assert.equal(copyTargetFilter('x'), 'all');
});

test('daty eventu i terminu zapytania', () => {
  assert.equal(copyDate('2026-12-24'), '24.12.2026');
  assert.equal(copyDate('2026-12-24T18:00'), '24.12.2026');
  // Event o 23:30 UTC to już następny dzień w Polsce.
  assert.equal(copyDate('2026-06-20T23:30:00+00:00'), '21.06.2026');
  assert.equal(copyDate('wiosna 2027'), 'wiosna 2027');
  assert.equal(copyDate(null), '');
});

test('lista: zapytania przed eventami, bez bieżącego miejsca i powtórzeń', () => {
  const list = copyTargetList(
    [
      { id: E1, name: 'Gala firmowa', event_date: '2026-11-14T17:00:00+00:00', location: 'Olsztyn', status: 'settled' },
      { id: E2, name: '', event_date: null, location: null, status: 'offer_accepted' },
      { id: E2, name: 'Powtórka', event_date: null },
      { id: 'nie-uuid', name: 'Zły' },
    ],
    [
      { id: I1, title: 'Zapytanie: Wesele', inquiry_stage: 'new', termin: '2027-05-15', organization: null, contact: { full_name: 'Anna Nowak' } },
      { id: I2, title: 'Konferencja', inquiry_stage: 'proposal', termin: null, organization: [{ name: 'Firma SA', alias: 'Firma' }], contact: null },
    ],
    { ...labels, excludeInquiryId: I2 },
  );
  assert.deepEqual(list, [
    { kind: 'inquiry', id: I1, name: 'Wesele', detail: 'Anna Nowak · termin 15.05.2027 · Nowe zapytanie' },
    { kind: 'event', id: E1, name: 'Gala firmowa', detail: '14.11.2026 · Olsztyn · Rozliczone' },
    { kind: 'event', id: E2, name: 'Event', detail: 'Oferta zaakceptowana' },
  ]);
  const withoutEvent = copyTargetList([{ id: E1, name: 'Gala' }], [{ id: I2, title: 'Konferencja', organization: { name: 'Firma SA', alias: '' } }], { ...labels, excludeEventId: E1 });
  assert.deepEqual(withoutEvent, [{ kind: 'inquiry', id: I2, name: 'Konferencja', detail: 'Firma SA' }]);
});

test('wynik kopii: liczba pozycji i suma netto jak na liście kalkulacji', () => {
  const copied = copiedCalculation({
    calculation: { id: C1, name: 'Wesele 120 osób', event_id: null, inquiry_id: I1 },
    items: [
      { quantity: 4, unit_price: 350, days: 1 },
      { quantity: 1, unit_price: 500, days: 2 },
      { quantity: 1, unit_price: 2.5, days: 240 },
      { quantity: 3, unit_price: 0.333, days: 0 },
    ],
  });
  assert.deepEqual(copied, { calculationId: C1, name: 'Wesele 120 osób', eventId: null, inquiryId: I1, itemsCount: 4, total: 3001 });
  assert.throws(() => copiedCalculation({ calculation: null, items: [] }), /Nie udało się skopiować kalkulacji/);
  assert.throws(() => copiedCalculation(null), /Nie udało się skopiować kalkulacji/);
});

test('komunikaty', () => {
  assert.equal(copyFailureMessage({ code: '42501', message: 'new row violates row-level security policy for table "event_calculations"' }),
    'Nie masz uprawnień do dodania kalkulacji w wybranym evencie lub zapytaniu.');
  assert.equal(copyFailureMessage({ code: 'P0002', message: 'Nie znaleziono zapytania.' }), 'Nie znaleziono zapytania.');
  assert.equal(copyFailureMessage({ code: '22023', message: 'Wybierz jeden event albo jedno zapytanie.' }), 'Wybierz jeden event albo jedno zapytanie.');
  assert.equal(copyFailureMessage({ code: 'XX000', message: 'internal' }), 'Nie udało się skopiować kalkulacji.');
  assert.equal(copyFailureMessage(new Error('fetch failed')), 'Nie udało się skopiować kalkulacji.');
  assert.equal(copySuccessMessage({ kind: 'inquiry', name: 'Wesele' }), 'Skopiowano kalkulację do zapytania „Wesele”.');
  assert.equal(copySuccessMessage({ kind: 'event', name: 'Gala' }), 'Skopiowano kalkulację do eventu „Gala”.');
});
