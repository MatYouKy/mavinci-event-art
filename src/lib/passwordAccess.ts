// Wiadomości dostępowe zawsze kierują do produkcji, także wysłane z lokalnego CRM.
// Adres żądania, nagłówek Host i zmienne środowiska nie mogą zmienić tej domeny.
export const PASSWORD_ACCESS_ORIGIN = 'https://mavinci.pl';

export type PasswordAccessPortal = 'seller' | 'crm';
export type PasswordAccessType = 'invite' | 'recovery';

export function passwordAccessUrl(
  portal: PasswordAccessPortal,
  tokenHash?: string,
  type: PasswordAccessType = 'recovery',
) {
  const url = new URL(portal === 'seller' ? '/seller/set-password' : '/reset-password', PASSWORD_ACCESS_ORIGIN);
  if (tokenHash) {
    url.searchParams.set('token_hash', tokenHash);
    url.searchParams.set('type', type);
  }
  return url.toString();
}

// Własny link dostępowy (`?access=`): token z tabeli `password_access_links`, ważny dłużej niż link Supabase
// i niezużywany przy otwarciu strony. Token Supabase powstaje dopiero przy zapisie hasła (`/bridge/auth/access-link`).
export const ACCESS_LINK_DAYS = 14;

export function passwordAccessLinkUrl(portal: PasswordAccessPortal, accessToken: string) {
  const url = new URL(portal === 'seller' ? '/seller/set-password' : '/reset-password', PASSWORD_ACCESS_ORIGIN);
  url.searchParams.set('access', accessToken);
  return url.toString();
}

export type AccessLinkStatus = 'ok' | 'expired' | 'used' | 'missing';

export function accessLinkStatus(
  link: { expires_at: string | Date; used_at?: string | Date | null } | null | undefined,
  now: Date = new Date(),
): AccessLinkStatus {
  if (!link) return 'missing';
  if (link.used_at) return 'used';
  return new Date(link.expires_at).getTime() > now.getTime() ? 'ok' : 'expired';
}

/** Adres do pokazania na stronie z linku (np. `an***@zamekryn.pl`) — bez ujawniania całego loginu obcej osobie. */
export function maskEmail(email: string) {
  const [name, domain] = String(email || '').split('@');
  if (!domain) return '';
  const visible = name.length <= 2 ? name.slice(0, 1) : name.slice(0, 2);
  return `${visible}***@${domain}`;
}

export const ACCESS_LINK_MESSAGES: Record<Exclude<AccessLinkStatus, 'ok'>, string> = {
  missing: 'Ten link nie istnieje albo jest niepełny. Skopiuj cały adres z wiadomości albo poproś opiekuna w MAVINCI o nowy dostęp.',
  expired: 'Ten link wygasł. Poproś opiekuna w MAVINCI o ponowne wysłanie dostępu.',
  used: 'Hasło do tego konta zostało już ustawione. Zaloguj się — a jeśli nie pamiętasz hasła, użyj „Nie pamiętasz hasła?” na ekranie logowania.',
};
