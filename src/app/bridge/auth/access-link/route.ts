import { NextRequest, NextResponse } from 'next/server';

import { createSupabaseAdminClient } from '@/lib/supabase/admin.server';
import { accessDeviceLabel, accessLinkStatus, maskEmail, passwordAccessUrl } from '@/lib/passwordAccess';
import { findPasswordAccessLink, recordPortalAccessEvent } from '@/lib/passwordAccessLinks.server';

export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * Własne linki dostępowe (`?access=` na /seller/set-password, tabela `password_access_links`).
 *
 * GET `?token=` — tylko sprawdza link (ważny / wygasł / zastąpiony / hasło już ustawione). Niczego nie zużywa, więc skaner
 * poczty, który otwiera linki z wiadomości, nie psuje dostępu. Wywołuje go skrypt strony, więc otwarcie oznacza stronę
 * wczytaną w przeglądarce — trafia do dziennika dostępu sprzedawcy („Otworzył link”, u522).
 * POST `{ action: 'redeem', token }` — wywoływany dopiero przy zapisie hasła: tworzy świeży token Supabase (recovery)
 * i zwraca jego skrót; przeglądarka od razu robi `verifyOtp`, więc godzinny limit Supabase nie ma znaczenia.
 * Recovery potwierdza też adres konta, które nie przyjęło jeszcze zaproszenia.
 * POST `{ action: 'complete', token? }` z sesją — hasło zapisane: wszystkie linki tej osoby przestają działać.
 * POST `{ action: 'failed', token, stage, code, message }` — strona nie zapisała hasła (potwierdzenie linku albo zapis):
 * opiekun widzi powód w dzienniku dostępu.
 */
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token') || '';
  const admin = createSupabaseAdminClient();
  const link = await findPasswordAccessLink(admin, token);
  const status = accessLinkStatus(link);
  if (link) {
    await recordPortalAccessEvent(admin, {
      event: 'link_opened', linkId: link.id, authUserId: link.auth_user_id,
      detail: { status, device: accessDeviceLabel(request.headers.get('user-agent')) },
    });
  }
  return NextResponse.json({
    status,
    email: link ? maskEmail(link.email) : null,
    type: link?.link_type || null,
    portal: link?.portal || null,
  }, { headers: NO_STORE });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const admin = createSupabaseAdminClient();
    const device = accessDeviceLabel(request.headers.get('user-agent'));

    if (body?.action === 'complete') {
      const bearer = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
      if (!bearer) return NextResponse.json({ error: 'Brak sesji' }, { status: 401, headers: NO_STORE });
      const { data: authData, error: authError } = await admin.auth.getUser(bearer);
      if (authError || !authData.user) return NextResponse.json({ error: 'Sesja wygasła' }, { status: 401, headers: NO_STORE });
      await admin
        .from('password_access_links')
        .update({ used_at: new Date().toISOString() })
        .eq('auth_user_id', authData.user.id)
        .is('used_at', null);
      const link = body?.token ? await findPasswordAccessLink(admin, String(body.token)) : null;
      await recordPortalAccessEvent(admin, {
        event: 'password_set', authUserId: authData.user.id,
        linkId: link && link.auth_user_id === authData.user.id ? link.id : null, detail: { device },
      });
      return NextResponse.json({ success: true }, { headers: NO_STORE });
    }

    if (body?.action === 'failed') {
      const link = await findPasswordAccessLink(admin, String(body?.token || ''));
      if (link) {
        await recordPortalAccessEvent(admin, {
          event: 'password_failed', linkId: link.id, authUserId: link.auth_user_id,
          detail: {
            stage: body?.stage === 'verify' ? 'verify' : 'update',
            code: typeof body?.code === 'string' ? body.code.replace(/[^a-z0-9_]/gi, '').slice(0, 60) : null,
            message: typeof body?.message === 'string' ? body.message.trim().slice(0, 200) : null,
            device,
          },
        });
      }
      return NextResponse.json({ success: true }, { headers: NO_STORE });
    }

    if (body?.action !== 'redeem') return NextResponse.json({ error: 'Nieznana operacja' }, { status: 400, headers: NO_STORE });

    const link = await findPasswordAccessLink(admin, String(body?.token || ''));
    const status = accessLinkStatus(link);
    if (!link || status !== 'ok') {
      return NextResponse.json({ status, error: 'Link nie jest już ważny' }, { status: 410, headers: NO_STORE });
    }

    const { data: userData, error: userError } = await admin.auth.admin.getUserById(link.auth_user_id);
    if (userError || !userData.user?.email) {
      return NextResponse.json({ status: 'missing', error: 'Konto z tego linku już nie istnieje' }, { status: 410, headers: NO_STORE });
    }

    const { data, error } = await admin.auth.admin.generateLink({
      type: 'recovery',
      email: userData.user.email,
      options: { redirectTo: passwordAccessUrl(link.portal === 'crm' ? 'crm' : 'seller') },
    });
    const tokenHash = data?.properties?.hashed_token;
    if (error || !tokenHash) {
      console.error('Nie udało się przygotować tokenu dla linku dostępowego:', error);
      return NextResponse.json({ error: 'Nie udało się przygotować dostępu. Spróbuj ponownie za chwilę.' }, { status: 500, headers: NO_STORE });
    }

    await admin
      .from('password_access_links')
      .update({ redeem_count: (link.redeem_count || 0) + 1, last_redeemed_at: new Date().toISOString() })
      .eq('id', link.id);
    await recordPortalAccessEvent(admin, { event: 'password_started', linkId: link.id, authUserId: link.auth_user_id, detail: { device } });

    return NextResponse.json({ tokenHash, type: 'recovery' }, { headers: NO_STORE });
  } catch (error: any) {
    console.error('Błąd linku dostępowego:', error);
    return NextResponse.json({ error: error?.message || 'Nie udało się sprawdzić linku' }, { status: 500, headers: NO_STORE });
  }
}
