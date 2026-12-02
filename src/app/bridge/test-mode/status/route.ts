import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { TEST_MODE_KEY_COOKIE, parseTestKey } from '@/lib/testMode/shared';
import { readTestSessionRow } from '@/lib/testMode/session.server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * Czy sesja testowa tej przeglądarki jeszcze trwa (`docs/test-mode.md`) — pasek trybu (`TestModeBar`) sprawdza to przy powrocie
 * do karty i co minutę. `active: false` — sesja zakończona gdzie indziej (nowe wejście na Macu albo w telefonie, 8 godzin,
 * przerwanie) albo brak ciasteczka; pasek wychodzi wtedy z trybu sam. Błąd odczytu bazy — bez decyzji (`active: true`).
 */

const json = (body: Record<string, unknown>) => NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });

export async function GET() {
  const key = parseTestKey(cookies().get(TEST_MODE_KEY_COOKIE)?.value);
  if (!key) return json({ active: false });
  try {
    const found = await readTestSessionRow(key.id, key.secret);
    return json({ active: Boolean(found?.row.active) });
  } catch (error) {
    console.error('[test-mode/status]', error);
    return json({ active: true, unknown: true });
  }
}
