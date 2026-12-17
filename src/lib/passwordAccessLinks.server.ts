import 'server-only';
import { createHash, randomBytes } from 'node:crypto';

import type { createSupabaseAdminClient } from '@/lib/supabase/admin.server';
import {
  ACCESS_LINK_DAYS, passwordAccessLinkUrl,
  type PasswordAccessPortal, type PasswordAccessType,
} from '@/lib/passwordAccess';

type Admin = ReturnType<typeof createSupabaseAdminClient>;

export const hashAccessToken = (token: string) => createHash('sha256').update(token).digest('hex');

/**
 * Nowy link dostępowy (tabela `password_access_links`, 14 dni). Wcześniejsze niewykorzystane linki tej osoby
 * dalej działają — sprzedawca może kliknąć starszą wiadomość. Wszystkie wygasają, gdy ustawi hasło.
 */
export async function createPasswordAccessLink(admin: Admin, options: {
  authUserId: string;
  email: string;
  portal: PasswordAccessPortal;
  type: PasswordAccessType;
  createdBy?: string | null;
}) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + ACCESS_LINK_DAYS * 24 * 60 * 60 * 1000);
  const { error } = await admin.from('password_access_links').insert({
    token_hash: hashAccessToken(token),
    auth_user_id: options.authUserId,
    email: options.email,
    portal: options.portal,
    link_type: options.type,
    expires_at: expiresAt.toISOString(),
    created_by: options.createdBy || null,
  });
  if (error) throw new Error(`Nie udało się zapisać linku dostępowego: ${error.message}`);
  return { url: passwordAccessLinkUrl(options.portal, token), expiresAt };
}

export async function findPasswordAccessLink(admin: Admin, token: string) {
  if (!token || token.length < 20 || token.length > 200) return null;
  const { data } = await admin
    .from('password_access_links')
    .select('id,auth_user_id,email,portal,link_type,expires_at,used_at,redeem_count')
    .eq('token_hash', hashAccessToken(token))
    .maybeSingle();
  return data;
}
