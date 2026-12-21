import 'server-only';
import { createHash, randomBytes } from 'node:crypto';

import type { createSupabaseAdminClient } from '@/lib/supabase/admin.server';
import {
  ACCESS_LINK_DAYS, passwordAccessLinkUrl,
  type PasswordAccessPortal, type PasswordAccessType,
} from '@/lib/passwordAccess';

type Admin = ReturnType<typeof createSupabaseAdminClient>;
export type PasswordAccessDelivery = 'email' | 'link' | 'reset';

export const hashAccessToken = (token: string) => createHash('sha256').update(token).digest('hex');

// Przed migracją 20261221100000 tabela nie ma nowych kolumn (sprzedawca, sposób wysyłki, unieważnienie) — wtedy linki działają
// jak dotąd, bez dziennika. Błąd PostgREST „kolumna nie istnieje” (PGRST204 przy zapisie, 42703 przy odczycie).
const missingColumn = (error: { code?: string; message?: string } | null) =>
  Boolean(error && (error.code === 'PGRST204' || error.code === '42703' || /column .* does not exist|Could not find the .* column/i.test(error.message || '')));

/**
 * Nowy link dostępowy (tabela `password_access_links`, 14 dni). Po wysłaniu (`finalizePasswordAccessLink`) zastępuje
 * wcześniejsze niewykorzystane linki tej osoby — działa tylko najnowszy, więc opiekun wie, który link jest ważny (u522).
 * Wszystkie wygasają, gdy sprzedawca ustawi hasło.
 */
export async function createPasswordAccessLink(admin: Admin, options: {
  authUserId: string;
  email: string;
  portal: PasswordAccessPortal;
  type: PasswordAccessType;
  createdBy?: string | null;
  salesPartnerId?: string | null;
  delivery?: PasswordAccessDelivery | null;
}) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + ACCESS_LINK_DAYS * 24 * 60 * 60 * 1000);
  const base = {
    token_hash: hashAccessToken(token),
    auth_user_id: options.authUserId,
    email: options.email,
    portal: options.portal,
    link_type: options.type,
    expires_at: expiresAt.toISOString(),
    created_by: options.createdBy || null,
  };
  let { data, error } = await admin.from('password_access_links')
    .insert({ ...base, sales_partner_id: options.salesPartnerId || null, delivery: options.delivery || null }).select('id').single();
  if (missingColumn(error)) ({ data, error } = await admin.from('password_access_links').insert(base).select('id').single());
  if (error || !data) throw new Error(`Nie udało się zapisać linku dostępowego: ${error?.message || 'brak odpowiedzi bazy'}`);
  return { id: data.id as string, url: passwordAccessLinkUrl(options.portal, token), expiresAt };
}

export async function findPasswordAccessLink(admin: Admin, token: string) {
  if (!token || token.length < 20 || token.length > 200) return null;
  const tokenHash = hashAccessToken(token);
  const { data, error } = await admin
    .from('password_access_links')
    .select('id,auth_user_id,email,portal,link_type,expires_at,used_at,revoked_at,redeem_count,sales_partner_id')
    .eq('token_hash', tokenHash)
    .maybeSingle();
  if (!missingColumn(error)) return data;
  const { data: legacy } = await admin
    .from('password_access_links')
    .select('id,auth_user_id,email,portal,link_type,expires_at,used_at,redeem_count')
    .eq('token_hash', tokenHash)
    .maybeSingle();
  return legacy ? { ...legacy, revoked_at: null as string | null, sales_partner_id: null as string | null } : null;
}

/**
 * Zdarzenie w dzienniku dostępu sprzedawcy (`record_portal_access_event`, migracja 20261221100000). Konto, link albo adres,
 * który nie należy do sprzedawcy, baza pomija. Błąd zapisu (np. przed migracją) nigdy nie przerywa logowania ani wysyłki.
 */
export async function recordPortalAccessEvent(admin: Admin, event: {
  event: 'link_created' | 'link_opened' | 'password_started' | 'password_failed' | 'password_set'
    | 'link_revoked' | 'login_ok' | 'login_failed' | 'reset_requested' | 'portal_denied';
  authUserId?: string | null;
  email?: string | null;
  linkId?: string | null;
  detail?: Record<string, unknown>;
  actorId?: string | null;
}) {
  try {
    const { error } = await admin.rpc('record_portal_access_event', {
      p_event: event.event,
      p_auth_user: event.authUserId || null,
      p_email: event.email || null,
      p_link: event.linkId || null,
      p_detail: Object.fromEntries(Object.entries(event.detail || {}).filter(([, value]) => value !== null && value !== undefined && value !== '')),
      p_actor: event.actorId || null,
    });
    if (error) console.warn('Dziennik dostępu sprzedawcy:', error.message);
  } catch (error) {
    console.warn('Dziennik dostępu sprzedawcy:', error);
  }
}

/**
 * Link wysłany (e-mail z CRM, skopiowany przez opiekuna albo reset z ekranu logowania): wcześniejsze niewykorzystane linki
 * tej osoby przestają działać (`revoke_reason = 'replaced'`), a dziennik dostaje „Nowy link” (reset — osobne zdarzenie trasy).
 */
export async function finalizePasswordAccessLink(admin: Admin, link: { id: string; expiresAt: Date }, options: {
  authUserId: string;
  type: PasswordAccessType;
  delivery: PasswordAccessDelivery;
  actorId?: string | null;
}) {
  const { error } = await admin
    .from('password_access_links')
    .update({ revoked_at: new Date().toISOString(), revoke_reason: 'replaced' })
    .eq('auth_user_id', options.authUserId)
    .neq('id', link.id)
    .is('used_at', null)
    .is('revoked_at', null);
  if (error) console.warn('Nie udało się zastąpić starszych linków dostępowych:', error.message);
  if (options.delivery !== 'reset') {
    await recordPortalAccessEvent(admin, {
      event: 'link_created', authUserId: options.authUserId, linkId: link.id, actorId: options.actorId,
      detail: { delivery: options.delivery, type: options.type, expires_at: link.expiresAt.toISOString() },
    });
  }
}

/** Link, którego nie udało się wysłać (błąd poczty) — usuwany, żeby nie zastąpił wcześniejszego ani nie mylił opiekuna. */
export async function discardPasswordAccessLink(admin: Admin, linkId: string) {
  const { error } = await admin.from('password_access_links').delete().eq('id', linkId);
  if (error) console.warn('Nie udało się usunąć niewysłanego linku dostępowego:', error.message);
}

/** „Unieważnij linki” (opiekun): wszystkie ważne linki osoby przestają działać. Zwraca liczbę unieważnionych. */
export async function revokePasswordAccessLinks(admin: Admin, options: { authUserId: string; actorId?: string | null }) {
  const { data, error } = await admin
    .from('password_access_links')
    .update({ revoked_at: new Date().toISOString(), revoked_by: options.actorId || null, revoke_reason: 'revoked' })
    .eq('auth_user_id', options.authUserId)
    .is('used_at', null)
    .is('revoked_at', null)
    .gt('expires_at', new Date().toISOString())
    .select('id');
  if (error) throw new Error(`Nie udało się unieważnić linków: ${error.message}`);
  const revoked = (data || []).length;
  if (revoked) {
    await recordPortalAccessEvent(admin, { event: 'link_revoked', authUserId: options.authUserId, actorId: options.actorId, detail: { count: revoked } });
  }
  return revoked;
}
