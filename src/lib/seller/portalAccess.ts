/**
 * Dostęp sprzedawcy do portalu dla opiekuna (u522): konto, linki do ustawienia hasła, próby logowania i odmowy portalu.
 * Fakty liczy baza (`get_seller_portal_access`, `get_seller_portal_access_list`, migracja
 * 20261221100000_seller_portal_access_tracking.sql); tutaj tylko odczyt, diagnoza („co się dzieje i co zrobić”) i teksty —
 * te same w CRM, na Macu (`src/lib/native/sellers.ts`) i w aplikacji mobilnej. Bez zależności od Reacta i Supabase.
 * Kopia 1:1: src/lib/seller/portalAccess.ts ↔ mobile/src/lib/sellerPortalAccess.ts (scripts/ci/check-shared-copies.mjs).
 */

export const SELLER_PORTAL_ACCESS_MIGRATION = '20261221100000_seller_portal_access_tracking.sql';

export type SellerAccessLinkState = 'active' | 'expired' | 'used' | 'revoked';
export type SellerAccessDelivery = 'email' | 'link' | 'reset';
export type SellerAccessEventKind =
  | 'link_created' | 'link_opened' | 'password_started' | 'password_failed' | 'password_set'
  | 'link_revoked' | 'login_ok' | 'login_failed' | 'reset_requested' | 'portal_denied';

export type SellerAccessLink = {
  id: string;
  created_at: string;
  created_by_name: string | null;
  delivery: SellerAccessDelivery | null;
  type: 'invite' | 'recovery';
  expires_at: string;
  state: SellerAccessLinkState;
  open_count: number;
  first_opened_at: string | null;
  last_opened_at: string | null;
  redeem_count: number;
  last_redeemed_at: string | null;
  used_at: string | null;
  revoked_at: string | null;
  revoke_reason: 'replaced' | 'revoked' | null;
};

export type SellerAccessAccount = {
  email: string;
  email_matches: boolean;
  created_at: string | null;
  confirmed_at: string | null;
  has_password: boolean;
  last_sign_in_at: string | null;
  banned: boolean;
};

export type SellerAccessEvent = {
  id: string;
  event: SellerAccessEventKind;
  at: string;
  detail: Record<string, unknown>;
  link_id: string | null;
  actor_name: string | null;
};

export type SellerPortalAccess = {
  partner_id: string;
  enabled: boolean;
  status: string;
  contact_email: string | null;
  account: SellerAccessAccount | null;
  /** Profil wskazuje konto logowania, którego już nie ma. */
  account_missing: boolean;
  /** Najnowszy link (pierwszy z `links`). */
  link: SellerAccessLink | null;
  links: SellerAccessLink[];
  last_success_at: string | null;
  /** Nieudane logowania od ostatniego udanego wejścia (logowanie albo ustawienie hasła). */
  failed_logins: number;
  last_failed: { at: string; code: string | null; email_kind: 'account' | 'contact' | null } | null;
  last_login_ok_at: string | null;
  denied: { at: string; reason: string | null } | null;
  reset_requested_at: string | null;
  password_failure: { at: string; stage: string | null; code: string | null; message: string | null } | null;
  /** Tylko karta sprzedawcy (`get_seller_portal_access`). */
  events: SellerAccessEvent[];
};

const EVENT_KINDS: SellerAccessEventKind[] = ['link_created', 'link_opened', 'password_started', 'password_failed', 'password_set',
  'link_revoked', 'login_ok', 'login_failed', 'reset_requested', 'portal_denied'];

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null);
const count = (value: unknown): number => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
};
const time = (value: string | null | undefined): number => {
  const parsed = value ? new Date(value).getTime() : NaN;
  return Number.isFinite(parsed) ? parsed : NaN;
};

function parseLink(raw: unknown): SellerAccessLink | null {
  const item = record(raw);
  const id = text(item.id);
  const createdAt = text(item.created_at);
  const expiresAt = text(item.expires_at);
  if (!id || !createdAt || !expiresAt) return null;
  const state = item.state === 'expired' || item.state === 'used' || item.state === 'revoked' ? item.state : 'active';
  const delivery = item.delivery === 'email' || item.delivery === 'link' || item.delivery === 'reset' ? item.delivery : null;
  return {
    id, created_at: createdAt, created_by_name: text(item.created_by_name), delivery,
    type: item.type === 'recovery' ? 'recovery' : 'invite', expires_at: expiresAt, state,
    open_count: count(item.open_count), first_opened_at: text(item.first_opened_at), last_opened_at: text(item.last_opened_at),
    redeem_count: count(item.redeem_count), last_redeemed_at: text(item.last_redeemed_at), used_at: text(item.used_at),
    revoked_at: text(item.revoked_at), revoke_reason: item.revoke_reason === 'replaced' || item.revoke_reason === 'revoked' ? item.revoke_reason : null,
  };
}

/** Odczyt odpowiedzi bazy (karta albo element listy). `null` — brak danych albo nieznany kształt. */
export function parseSellerPortalAccess(raw: unknown): SellerPortalAccess | null {
  const data = record(raw);
  const partnerId = text(data.partner_id);
  if (!partnerId) return null;
  const accountRaw = data.account == null ? null : record(data.account);
  const account: SellerAccessAccount | null = accountRaw ? {
    email: text(accountRaw.email) || '',
    email_matches: accountRaw.email_matches !== false,
    created_at: text(accountRaw.created_at),
    confirmed_at: text(accountRaw.confirmed_at),
    has_password: accountRaw.has_password === true,
    last_sign_in_at: text(accountRaw.last_sign_in_at),
    banned: accountRaw.banned === true,
  } : null;
  const links = (Array.isArray(data.links) ? data.links : []).map(parseLink).filter((link): link is SellerAccessLink => Boolean(link));
  const failed = data.last_failed == null ? null : record(data.last_failed);
  const denied = data.denied == null ? null : record(data.denied);
  const passwordFailure = data.password_failure == null ? null : record(data.password_failure);
  const events = (Array.isArray(data.events) ? data.events : []).flatMap((raw): SellerAccessEvent[] => {
    const item = record(raw);
    const id = text(item.id);
    const at = text(item.at);
    const event = EVENT_KINDS.find((kind) => kind === item.event);
    return id && at && event ? [{ id, event, at, detail: record(item.detail), link_id: text(item.link_id), actor_name: text(item.actor_name) }] : [];
  });
  return {
    partner_id: partnerId,
    enabled: data.enabled === true,
    status: text(data.status) || 'onboarding',
    contact_email: text(data.contact_email),
    account,
    account_missing: data.account_missing === true,
    link: links[0] || null,
    links,
    last_success_at: text(data.last_success_at),
    failed_logins: count(data.failed_logins),
    last_failed: failed && text(failed.at) ? {
      at: text(failed.at) as string, code: text(failed.code),
      email_kind: failed.email_kind === 'account' || failed.email_kind === 'contact' ? failed.email_kind : null,
    } : null,
    last_login_ok_at: text(data.last_login_ok_at),
    denied: denied && text(denied.at) ? { at: text(denied.at) as string, reason: text(denied.reason) } : null,
    reset_requested_at: text(data.reset_requested_at),
    password_failure: passwordFailure && text(passwordFailure.at) ? {
      at: text(passwordFailure.at) as string, stage: text(passwordFailure.stage), code: text(passwordFailure.code), message: text(passwordFailure.message),
    } : null,
    events,
  };
}

/** Lista „moich” sprzedawców (`get_seller_portal_access_list`) — według identyfikatora sprzedawcy. */
export function parseSellerPortalAccessList(raw: unknown): Map<string, SellerPortalAccess> {
  const map = new Map<string, SellerPortalAccess>();
  for (const item of Array.isArray(raw) ? raw : []) {
    const access = parseSellerPortalAccess(item);
    if (access) map.set(access.partner_id, access);
  }
  return map;
}

// ---------------------------------------------------------------------------------------------------------------
// Teksty
// ---------------------------------------------------------------------------------------------------------------

/** Data dzienna po polsku (np. „18 grudnia”); bez strefy czasowej, gdy środowisko jej nie obsługuje. */
export function formatAccessDay(value: string | null | undefined): string {
  const parsed = time(value);
  if (!Number.isFinite(parsed)) return '';
  const date = new Date(parsed);
  try {
    return date.toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', timeZone: 'Europe/Warsaw' });
  } catch {
    return date.toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' });
  }
}

export const SELLER_ACCESS_LINK_STATE_LABELS: Record<SellerAccessLinkState, string> = {
  active: 'Ważny',
  expired: 'Wygasł',
  used: 'Hasło ustawione',
  revoked: 'Unieważniony',
};

export const SELLER_ACCESS_DELIVERY_LABELS: Record<SellerAccessDelivery, string> = {
  email: 'E-mail z CRM',
  link: 'Skopiowany link',
  reset: 'Reset z ekranu logowania',
};

export const SELLER_ACCESS_EVENT_LABELS: Record<SellerAccessEventKind, string> = {
  link_created: 'Nowy link do ustawienia hasła',
  link_opened: 'Otworzył link',
  password_started: 'Zapisuje hasło',
  password_failed: 'Nie udało się zapisać hasła',
  password_set: 'Ustawił hasło',
  link_revoked: 'Unieważniono linki',
  login_ok: 'Zalogował się',
  login_failed: 'Nieudane logowanie',
  reset_requested: 'Poprosił o reset hasła',
  portal_denied: 'Portal odmówił dostępu',
};

/** Kody błędów logowania (Supabase Auth) zgłoszone przez stronę logowania. */
export const SELLER_LOGIN_FAILURE_LABELS: Record<string, string> = {
  invalid_credentials: 'Błędne hasło albo adres e-mail',
  email_not_confirmed: 'Konto nie zostało aktywowane',
  user_banned: 'Konto zablokowane',
  over_request_rate_limit: 'Za dużo prób — logowanie chwilowo wstrzymane',
  over_email_send_rate_limit: 'Za dużo prób — logowanie chwilowo wstrzymane',
  network: 'Brak połączenia z serwerem',
};

export const SELLER_ACCESS_DENIED_LABELS: Record<string, string> = {
  portal_disabled: 'dostęp do portalu był wyłączony',
  inactive: 'sprzedawca nie był aktywny',
  no_contact: 'profil nie ma osoby z kontaktów',
  other: 'portal nie wczytał danych sprzedawcy',
};

const OPEN_STATUS_LABELS: Record<string, string> = {
  expired: 'link był już nieważny (wygasł)',
  used: 'hasło było już ustawione',
  revoked: 'link był już zastąpiony nowym',
};

const failureLabel = (code: string | null | undefined) => (code && SELLER_LOGIN_FAILURE_LABELS[code]) || 'Logowanie nie powiodło się';

export type SellerAccessTone = 'success' | 'waiting' | 'warning' | 'danger' | 'neutral';

/** Tytuł, szczegóły i ton zdarzenia z dziennika (data — osobno, w formacie platformy). */
export function sellerAccessEventText(event: SellerAccessEvent): { title: string; detail: string | null; tone: SellerAccessTone } {
  const detail = event.detail;
  const device = text(detail.device);
  const join = (...parts: (string | null | undefined | false)[]) => parts.filter((part): part is string => Boolean(part)).join(' · ') || null;
  const title = SELLER_ACCESS_EVENT_LABELS[event.event];
  switch (event.event) {
    case 'link_created': {
      const delivery = detail.delivery === 'email' || detail.delivery === 'link' || detail.delivery === 'reset'
        ? SELLER_ACCESS_DELIVERY_LABELS[detail.delivery] : null;
      const expires = formatAccessDay(text(detail.expires_at));
      return { title, tone: 'neutral', detail: join(delivery, detail.type === 'recovery' ? 'nowe hasło' : 'pierwsze logowanie',
        expires ? `ważny do ${expires}` : null, event.actor_name) };
    }
    case 'link_opened':
      return { title, tone: detail.status && detail.status !== 'ok' ? 'warning' : 'waiting',
        detail: join(OPEN_STATUS_LABELS[String(detail.status || '')], device) };
    case 'password_started':
      return { title, tone: 'waiting', detail: device };
    case 'password_failed':
      return { title, tone: 'danger', detail: join(detail.stage === 'verify' ? 'potwierdzenie linku' : 'zapis hasła', text(detail.message), device) };
    case 'password_set':
      return { title, tone: 'success', detail: device };
    case 'link_revoked': {
      const revoked = count(detail.count);
      return { title, tone: 'neutral', detail: join(revoked ? `linków: ${revoked}` : null, event.actor_name) };
    }
    case 'login_ok':
      return { title, tone: 'success', detail: device };
    case 'login_failed':
      return { title, tone: 'danger', detail: join(failureLabel(text(detail.code)),
        detail.email_kind === 'contact' ? 'adresem z kontaktu, który nie jest loginem' : null, device) };
    case 'reset_requested':
      return { title, tone: 'warning', detail: join('ekran logowania', device) };
    case 'portal_denied':
      return { title, tone: 'danger', detail: SELLER_ACCESS_DENIED_LABELS[String(detail.reason || '')] || null };
    default:
      return { title, tone: 'neutral', detail: device };
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Diagnoza
// ---------------------------------------------------------------------------------------------------------------

export type SellerAccessCode =
  | 'disabled' | 'not_invited' | 'account_missing' | 'blocked' | 'denied'
  | 'link_not_opened' | 'link_opened' | 'no_password' | 'link_missing' | 'link_expired' | 'link_revoked'
  | 'email_mismatch' | 'login_failed' | 'password_set' | 'active';
/** Co opiekun może zrobić: zaprosić, wysłać nowy link, zmienić ustawienia dostępu albo nic (sprawa dla administratora). */
export type SellerAccessAction = 'invite' | 'renew' | 'settings' | 'none';

export type SellerAccessDiagnosis = {
  code: SellerAccessCode;
  tone: SellerAccessTone;
  /** Krótko — na liście sprzedawców. */
  label: string;
  title: string;
  detail: string;
  action: SellerAccessAction;
  actionLabel: string | null;
};

const after = (left: string | null | undefined, right: string | null | undefined) => {
  const a = time(left);
  const b = time(right);
  return Number.isFinite(a) && (!Number.isFinite(b) || a >= b);
};

function deliveryText(link: SellerAccessLink, email: string) {
  const who = link.created_by_name ? ` (${link.created_by_name})` : '';
  if (link.delivery === 'email') return `Wysłany e-mailem z CRM na ${email}${who}.`;
  if (link.delivery === 'link') return `Skopiowany${who} i przekazany poza CRM — sprawdź, czy dotarł.`;
  if (link.delivery === 'reset') return 'Wysłany na prośbę sprzedawcy („Nie pamiętasz hasła?”).';
  return `Wysłany${who}.`;
}

/** Co się dzieje z dostępem sprzedawcy i co zrobić — w CRM, na Macu i w aplikacji te same słowa. */
export function sellerAccessDiagnosis(access: SellerPortalAccess, now: Date = new Date()): SellerAccessDiagnosis {
  const make = (code: SellerAccessCode, tone: SellerAccessTone, label: string, title: string, detail: string,
    action: SellerAccessAction = 'none', actionLabel: string | null = null): SellerAccessDiagnosis =>
    ({ code, tone, label, title, detail: detail.trim(), action, actionLabel });
  const account = access.account;
  const link = access.link;
  const renew = 'Wyślij nowy link';

  if (!access.enabled || access.status !== 'active') {
    return make('disabled', 'neutral', 'Portal wyłączony',
      !access.enabled ? 'Dostęp do portalu jest wyłączony' : 'Sprzedawca nie jest aktywny',
      'Po zalogowaniu sprzedawca zobaczy „Konto nie ma jeszcze dostępu”. Włącz dostęp i ustaw status „Aktywny” w ustawieniach sprzedawcy.',
      'settings', 'Ustawienia dostępu');
  }
  if (access.account_missing) {
    return make('account_missing', 'danger', 'Konto usunięte', 'Konto logowania już nie istnieje',
      'Profil wskazuje konto, którego nie ma w systemie logowania. Napisz do administratora — konto trzeba odłączyć i wysłać nowe zaproszenie.');
  }
  if (!account) {
    const tried = access.last_failed;
    return make('not_invited', tried ? 'warning' : 'neutral', 'Bez zaproszenia', 'Zaproszenie nie zostało wysłane',
      tried ? `Sprzedawca próbował się zalogować ${formatAccessDay(tried.at)}, ale nie ma jeszcze konta. Wyślij zaproszenie.`
        : 'Wyślij zaproszenie e-mailem albo skopiuj link do pierwszego logowania.',
      'invite', 'Wyślij zaproszenie');
  }
  if (account.banned) {
    return make('blocked', 'danger', 'Konto zablokowane', 'Konto logowania jest zablokowane', 'Logowanie zablokowano w systemie logowania. Napisz do administratora.');
  }
  // Odmowa po zalogowaniu z innego powodu niż wyłączony dostęp (ten jest wyżej i zniknął, skoro dotarliśmy tutaj).
  const denied = access.denied;
  if (denied && denied.reason !== 'portal_disabled' && denied.reason !== 'inactive' && after(denied.at, access.last_login_ok_at)
    && now.getTime() - time(denied.at) < 14 * 86_400_000) {
    return make('denied', 'danger', 'Odmowa dostępu', `Zalogował się ${formatAccessDay(denied.at)}, ale portal odmówił dostępu`,
      `Powód: ${SELLER_ACCESS_DENIED_LABELS[denied.reason || 'other'] || SELLER_ACCESS_DENIED_LABELS.other}. Sprawdź ustawienia sprzedawcy albo napisz do administratora.`,
      'settings', 'Ustawienia dostępu');
  }

  if (!account.has_password) {
    const failure = access.password_failure && (!link || after(access.password_failure.at, link.created_at)) ? access.password_failure : null;
    const failureNote = failure ? ` Zapis hasła nie powiódł się ${formatAccessDay(failure.at)}${failure.message ? `: ${failure.message}` : ''}.` : '';
    if (link && link.state === 'active') {
      if (!link.open_count) {
        return make('link_not_opened', 'waiting', 'Link nieotwarty', `Link z ${formatAccessDay(link.created_at)} nie został jeszcze otwarty`,
          `${deliveryText(link, account.email)} Ważny do ${formatAccessDay(link.expires_at)}. Jeśli wiadomość nie dotarła, sprawdź adres albo skopiuj nowy link i wyślij go SMS-em.`,
          'renew', renew);
      }
      return make('link_opened', link.redeem_count || failure ? 'warning' : 'waiting', 'Otworzył link, bez hasła',
        `Otworzył link ${formatAccessDay(link.last_opened_at)}, ale nie ustawił hasła`,
        `${link.redeem_count ? `Próbował zapisać hasło (${link.redeem_count}×).` : 'Nie zapisał hasła.'}${failureNote} Link jest ważny do ${formatAccessDay(link.expires_at)} — poproś, by otworzył go ponownie, albo wyślij nowy.`,
        'renew', renew);
    }
    if (account.last_sign_in_at) {
      return make('no_password', 'warning', 'Bez hasła', 'Wszedł z linku, ale nie ustawił hasła',
        `Ostatnie wejście ${formatAccessDay(account.last_sign_in_at)}. Bez hasła nie zaloguje się na mavinci.pl/login — wyślij nowy link, ustawi hasło.${failureNote}`,
        'renew', renew);
    }
    if (!link) {
      return make('link_missing', 'warning', 'Brak ważnego linku', 'Konto czeka na hasło, ale nie ma ważnego linku',
        'Wcześniejsze zaproszenie wygasło albo link nie powstał. Wyślij nowy link.', 'renew', renew);
    }
    if (link.state === 'revoked') {
      return make('link_revoked', 'warning', 'Link unieważniony', `Link unieważniono ${formatAccessDay(link.revoked_at)}`,
        'Wyślij nowy link, gdy sprzedawca będzie gotowy.', 'renew', renew);
    }
    return make('link_expired', 'warning', 'Link wygasł', `Link wygasł ${formatAccessDay(link.expires_at)}`,
      `${link.open_count ? `Otwierany ${link.open_count}×, ostatnio ${formatAccessDay(link.last_opened_at)}.` : 'Nie został otwarty.'}${failureNote} Wyślij nowy link.`,
      'renew', renew);
  }

  const failed = access.last_failed;
  if (access.failed_logins > 0 && failed) {
    const reset = access.reset_requested_at && after(access.reset_requested_at, access.last_success_at)
      ? ` Prosił o reset hasła ${formatAccessDay(access.reset_requested_at)}${link && link.state === 'active' ? ' — link czeka w jego skrzynce' : ''}.` : '';
    if (failed.email_kind === 'contact') {
      return make('email_mismatch', 'danger', 'Zły adres logowania',
        `Loguje się adresem ${access.contact_email || 'z kontaktu'}, a login konta to ${account.email}`,
        `Nieudane próby: ${access.failed_logins}, ostatnio ${formatAccessDay(failed.at)}. Przekaż sprzedawcy właściwy login albo popraw adres w kontakcie i wyślij nowy link.${reset}`,
        'renew', renew);
    }
    return make('login_failed', 'danger', 'Nieudane logowanie',
      `Nieudane logowanie: ${access.failed_logins}× (ostatnio ${formatAccessDay(failed.at)})`,
      `${failureLabel(failed.code)}. Login: ${account.email}.${reset} Wyślij link do ustawienia nowego hasła.`,
      'renew', 'Wyślij link do zmiany hasła');
  }
  if (!account.last_sign_in_at) {
    return make('password_set', 'waiting', 'Hasło ustawione', 'Hasło ustawione — jeszcze się nie logował', `Login: ${account.email}.`);
  }
  const mismatch = !account.email_matches && access.contact_email ? ` — inny niż e-mail w kontakcie (${access.contact_email})` : '';
  return make('active', 'success', 'Loguje się', `Ostatnie logowanie ${formatAccessDay(account.last_sign_in_at)}`, `Login: ${account.email}${mismatch}.`);
}
