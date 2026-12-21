import { NextRequest, NextResponse } from 'next/server';

import { createSupabaseAdminClient } from '@/lib/supabase/admin.server';
import { accessDeviceLabel } from '@/lib/passwordAccess';
import { recordPortalAccessEvent } from '@/lib/passwordAccessLinks.server';

export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * Próby logowania sprzedawców w dzienniku dostępu (u522) — opiekun widzi, że ktoś próbował się zalogować i dlaczego się nie
 * udało. Wywołuje ekran logowania (`/login`) i pulpit portalu (`/seller`).
 *
 * POST `{ outcome: 'failed', email, code }` — nieudane logowanie (kod błędu Supabase Auth). Baza zapisze je tylko wtedy,
 * gdy adres jest loginem sprzedawcy albo e-mailem z jego kontaktu; inne adresy pomija. Limit: 30 na godzinę.
 * POST `{ outcome: 'ok' }` z sesją — udane logowanie sprzedawcy.
 * POST `{ outcome: 'denied' }` z sesją — zalogował się, ale portal nie wczytał jego danych („Konto nie ma jeszcze dostępu”);
 * powód (wyłączony dostęp, nieaktywny profil, brak osoby) ustala baza.
 * Odpowiedź zawsze ta sama — nie zdradza, czy adres należy do sprzedawcy; błąd zapisu nie wpływa na logowanie.
 */
export async function POST(request: NextRequest) {
  const done = NextResponse.json({ ok: true }, { headers: NO_STORE });
  try {
    const body = await request.json().catch(() => ({}));
    const outcome = body?.outcome;
    const admin = createSupabaseAdminClient();
    const device = accessDeviceLabel(request.headers.get('user-agent'));

    if (outcome === 'failed') {
      const email = String(body?.email || '').trim().toLocaleLowerCase();
      if (!email || email.length > 254 || !/^\S+@\S+\.\S+$/.test(email)) return done;
      const code = typeof body?.code === 'string' ? body.code.replace(/[^a-z0-9_]/gi, '').slice(0, 60) : '';
      await recordPortalAccessEvent(admin, { event: 'login_failed', email, detail: { code: code || 'unknown', device } });
      return done;
    }

    if (outcome === 'ok' || outcome === 'denied') {
      const bearer = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
      if (!bearer) return done;
      const { data, error } = await admin.auth.getUser(bearer);
      if (error || !data.user) return done;
      await recordPortalAccessEvent(admin, {
        event: outcome === 'ok' ? 'login_ok' : 'portal_denied', authUserId: data.user.id, detail: { device },
      });
    }
  } catch (error) {
    console.warn('Dziennik logowania sprzedawcy:', error);
  }
  return done;
}
