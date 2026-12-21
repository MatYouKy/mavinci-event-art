// Diagnoza dostępu sprzedawcy do portalu (u522) — `src/lib/seller/portalAccess.ts`. Przypadki z grudnia 2026: link wysłany,
// ale nieotwarty; wejście z linku bez hasła; zaproszenie sprzed własnych linków (wygasło po godzinie); błędne hasło; login
// inny niż e-mail w kontakcie; odmowa portalu; wyłączony dostęp.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseSellerPortalAccess, parseSellerPortalAccessList, sellerAccessDiagnosis, sellerAccessEventText,
} from '../src/lib/seller/portalAccess.ts';
import { sellerReadinessSteps, type SellerReadinessFacts } from '../src/lib/seller/readiness.ts';

const NOW = new Date('2026-12-21T09:00:00Z');
const account = (patch: Record<string, unknown> = {}) => ({
  email: 'sprzedaz@hotel.pl', email_matches: true, created_at: '2026-12-14T10:00:00Z', confirmed_at: null,
  has_password: false, last_sign_in_at: null, banned: false, ...patch,
});
const link = (patch: Record<string, unknown> = {}) => ({
  id: 'l1', created_at: '2026-12-18T11:39:51Z', created_by_name: 'Mariusz Jegliński', delivery: 'email', type: 'invite',
  expires_at: '2027-01-01T11:39:51Z', state: 'active', open_count: 0, first_opened_at: null, last_opened_at: null,
  redeem_count: 0, last_redeemed_at: null, used_at: null, revoked_at: null, revoke_reason: null, ...patch,
});
const state = (patch: Record<string, unknown> = {}) => parseSellerPortalAccess({
  partner_id: 'p1', enabled: true, status: 'active', contact_email: 'sprzedaz@hotel.pl', account: account(),
  account_missing: false, links: [], failed_logins: 0, last_failed: null, last_login_ok_at: null, denied: null,
  reset_requested_at: null, password_failure: null, last_success_at: null, ...patch,
})!;
const diagnose = (patch: Record<string, unknown> = {}) => sellerAccessDiagnosis(state(patch), NOW);

test('link wysłany e-mailem, jeszcze nieotwarty — czekamy, można wysłać nowy', () => {
  const result = diagnose({ links: [link()] });
  assert.equal(result.code, 'link_not_opened');
  assert.equal(result.tone, 'waiting');
  assert.equal(result.action, 'renew');
  assert.match(result.title, /18 grudnia/);
  assert.match(result.detail, /e-mailem z CRM na sprzedaz@hotel\.pl \(Mariusz Jegliński\)/);
  assert.match(result.detail, /1 stycznia/);
});

test('link otwarty, próba zapisu hasła nieudana — ostrzeżenie z powodem', () => {
  const result = diagnose({
    links: [link({ open_count: 2, last_opened_at: '2026-12-19T08:00:00Z', redeem_count: 1 })],
    password_failure: { at: '2026-12-19T08:01:00Z', stage: 'update', code: 'weak_password', message: 'Hasło jest za słabe' },
  });
  assert.equal(result.code, 'link_opened');
  assert.equal(result.tone, 'warning');
  assert.match(result.detail, /Próbował zapisać hasło \(1×\)/);
  assert.match(result.detail, /Hasło jest za słabe/);
});

test('wszedł z dawnego linku, ale nie ustawił hasła — wyślij nowy link', () => {
  const result = diagnose({ account: account({ confirmed_at: '2026-12-16T08:40:00Z', last_sign_in_at: '2026-12-16T08:40:49Z' }) });
  assert.equal(result.code, 'no_password');
  assert.equal(result.action, 'renew');
  assert.match(result.detail, /16 grudnia/);
});

test('zaproszenie sprzed własnych linków (ważne godzinę) — brak ważnego linku', () => {
  assert.equal(diagnose().code, 'link_missing');
  assert.equal(diagnose({ links: [link({ state: 'expired', expires_at: '2026-12-20T00:00:00Z' })] }).code, 'link_expired');
  assert.equal(diagnose({ links: [link({ state: 'revoked', revoked_at: '2026-12-20T00:00:00Z' })] }).code, 'link_revoked');
});

test('hasło ustawione, potem błędne hasło — nieudane logowanie z liczbą prób', () => {
  const result = diagnose({
    account: account({ has_password: true, last_sign_in_at: '2026-12-18T10:04:28Z' }),
    failed_logins: 2, last_failed: { at: '2026-12-18T10:07:18Z', code: 'invalid_credentials', email_kind: 'account' },
  });
  assert.equal(result.code, 'login_failed');
  assert.equal(result.tone, 'danger');
  assert.match(result.title, /2×/);
  assert.equal(result.actionLabel, 'Wyślij link do zmiany hasła');
});

test('logowanie adresem z kontaktu, a login jest inny — zły adres logowania', () => {
  const result = diagnose({
    contact_email: 'nowy@hotel.pl',
    account: account({ email: 'stary@hotel.pl', email_matches: false, has_password: true, last_sign_in_at: '2026-12-14T09:23:00Z' }),
    failed_logins: 1, last_failed: { at: '2026-12-20T10:00:00Z', code: 'invalid_credentials', email_kind: 'contact' },
  });
  assert.equal(result.code, 'email_mismatch');
  assert.match(result.title, /nowy@hotel\.pl.*stary@hotel\.pl/);
});

test('aktywny sprzedawca — loguje się; inny login widać w szczegółach', () => {
  const ok = diagnose({ account: account({ has_password: true, last_sign_in_at: '2026-12-18T10:04:28Z' }) });
  assert.equal(ok.code, 'active');
  assert.equal(ok.tone, 'success');
  const mismatch = diagnose({ contact_email: 'nowy@hotel.pl', account: account({ email: 'stary@hotel.pl', email_matches: false, has_password: true, last_sign_in_at: '2026-12-18T10:04:28Z' }) });
  assert.match(mismatch.detail, /inny niż e-mail w kontakcie \(nowy@hotel\.pl\)/);
});

test('wyłączony dostęp, brak zaproszenia, próba logowania bez konta', () => {
  assert.equal(diagnose({ enabled: false }).code, 'disabled');
  assert.equal(diagnose({ status: 'inactive' }).action, 'settings');
  const none = diagnose({ account: null });
  assert.equal(none.code, 'not_invited');
  assert.equal(none.tone, 'neutral');
  const tried = diagnose({ account: null, failed_logins: 1, last_failed: { at: '2026-12-20T08:00:00Z', code: 'invalid_credentials', email_kind: 'contact' } });
  assert.equal(tried.tone, 'warning');
  assert.match(tried.detail, /próbował się zalogować 20 grudnia/);
});

test('odmowa portalu: wyłączony dostęp, który już włączono, nie wisi jako problem', () => {
  const active = account({ has_password: true, last_sign_in_at: '2026-12-18T10:04:28Z' });
  assert.equal(diagnose({ account: active, denied: { at: '2026-12-19T08:00:00Z', reason: 'portal_disabled' } }).code, 'active');
  const other = diagnose({ account: active, denied: { at: '2026-12-19T08:00:00Z', reason: 'other' }, last_login_ok_at: '2026-12-19T07:59:58Z' });
  assert.equal(other.code, 'denied');
  // Odmowa starsza niż ostatnie udane logowanie — już nieaktualna.
  assert.equal(diagnose({ account: active, denied: { at: '2026-12-19T08:00:00Z', reason: 'other' }, last_login_ok_at: '2026-12-20T08:00:00Z' }).code, 'active');
});

test('dziennik: teksty zdarzeń', () => {
  const opened = sellerAccessEventText({ id: 'e1', event: 'link_opened', at: '2026-12-19T08:00:00Z', detail: { status: 'revoked', device: 'iPhone · Safari' }, link_id: 'l1', actor_name: null });
  assert.equal(opened.title, 'Otworzył link');
  assert.equal(opened.detail, 'link był już zastąpiony nowym · iPhone · Safari');
  assert.equal(opened.tone, 'warning');
  const failed = sellerAccessEventText({ id: 'e2', event: 'login_failed', at: '2026-12-19T08:00:00Z', detail: { code: 'invalid_credentials', email_kind: 'contact' }, link_id: null, actor_name: null });
  assert.equal(failed.detail, 'Błędne hasło albo adres e-mail · adresem z kontaktu, który nie jest loginem');
  const created = sellerAccessEventText({ id: 'e3', event: 'link_created', at: '2026-12-18T11:39:51Z', detail: { delivery: 'link', type: 'invite', expires_at: '2027-01-01T11:39:51Z' }, link_id: 'l1', actor_name: 'Mariusz Jegliński' });
  assert.equal(created.detail, 'Skopiowany link · pierwsze logowanie · ważny do 1 stycznia · Mariusz Jegliński');
});

test('odczyt: lista po identyfikatorze, nieznane zdarzenia pominięte, najnowszy link pierwszy', () => {
  const map = parseSellerPortalAccessList([{ partner_id: 'a', enabled: true, status: 'active', links: [link({ id: 'new' }), link({ id: 'old' })] }, { bad: true }]);
  assert.equal(map.size, 1);
  assert.equal(map.get('a')?.link?.id, 'new');
  const parsed = parseSellerPortalAccess({ partner_id: 'a', events: [{ id: 'x', event: 'hack', at: '2026-12-19T08:00:00Z' }, { id: 'y', event: 'login_ok', at: '2026-12-19T08:00:00Z' }] });
  assert.deepEqual(parsed?.events.map((event) => event.id), ['y']);
});

test('gotowość do pracy: krok logowania mówi to samo co diagnoza', () => {
  const facts: SellerReadinessFacts = {
    status: 'active', partner_type: 'hotel_employee', person: { kind: 'contact', email: 'sprzedaz@hotel.pl' },
    organization: null, brands: null, manager: null,
    portal: { enabled: true, portal_account: 'active', last_sign_in_at: '2026-12-16T08:40:49Z' },
    guide: {}, activity: { offers: 0, first_offer_at: null, events: 0, inquiries: 0, qr_links: 0 },
  };
  const before = sellerReadinessSteps(facts).find((step) => step.key === 'portal')!;
  assert.equal(before.state, 'done'); // dotąd: „zalogował się”, choć nie ma hasła
  const access = diagnose({ account: account({ last_sign_in_at: '2026-12-16T08:40:49Z' }) });
  const after = sellerReadinessSteps(facts, access).find((step) => step.key === 'portal')!;
  assert.equal(after.state, 'todo');
  assert.match(after.detail, /nie ustawił hasła/);
  assert.deepEqual(after.action, { kind: 'resend', label: 'Wyślij nowy link' });
  const waiting = sellerReadinessSteps(facts, diagnose({ links: [link()] })).find((step) => step.key === 'portal')!;
  assert.equal(waiting.state, 'waiting');
});
