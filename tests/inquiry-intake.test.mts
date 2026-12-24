// Kiedy zapytanie wpłynęło i jak trafiło do lejka — `src/lib/CRM/inquiries/inquiryIntake.ts`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inquiryAge, inquiryIntake, inquiryShortDate } from '../src/lib/CRM/inquiries/inquiryIntake.ts';

test('formularz na stronie: data wiadomości, automatycznie, bez osobnego „dodane”', () => {
  const i = inquiryIntake({ source_kind: 'webhook', source_message_date: '2026-12-08T20:41:26Z' }, '2026-12-08T20:41:26Z', 'Mateusz Kwiatkowski');
  assert.equal(i.receivedAt, '2026-12-08T20:41:26Z');
  assert.equal(i.addedBy, 'Automatycznie ze strony');
  assert.equal(i.showAdded, false);
});

test('e-mail przepisany ręcznie później: wpłynęło wcześniej, dodał pracownik', () => {
  const i = inquiryIntake({ source_kind: 'email_manual', source_message_date: '2026-12-07T18:42:04Z' }, '2026-12-08T08:36:28Z', 'Anna Nowak');
  assert.equal(i.receivedAt, '2026-12-07T18:42:04Z');
  assert.equal(i.addedAt, '2026-12-08T08:36:28Z');
  assert.equal(i.addedBy, 'Z poczty, dodał(a): Anna Nowak');
  assert.equal(i.showAdded, true);
});

test('AI z poczty bez daty wiadomości — data dodania; twórca systemowy nie jest pokazywany', () => {
  const i = inquiryIntake({ source_kind: 'email_ai' }, '2026-12-16T16:46:08Z', 'Mateusz Kwiatkowski');
  assert.equal(i.receivedAt, '2026-12-16T16:46:08Z');
  assert.equal(i.addedBy, 'Automatycznie z poczty (AI)');
  assert.equal(i.showAdded, false);
});

test('ręczne bez twórcy', () => {
  assert.equal(inquiryIntake({}, '2026-12-01T10:00:00Z', null).addedBy, 'Dodane ręcznie');
  assert.equal(inquiryIntake(null, null, null).receivedAt, null);
});

test('krótka data i wiek', () => {
  const now = new Date('2026-12-23T10:00:00Z');
  assert.equal(inquiryShortDate('2026-12-08T20:41:26Z', now), '08.12, 21:41');
  assert.match(inquiryShortDate('2025-12-08T20:41:26Z', now), /2025/);
  assert.equal(inquiryAge('2026-12-08T20:41:26Z', now), '14 dni temu');
  assert.equal(inquiryAge('2026-12-23T07:00:00Z', now), 'dziś');
});
