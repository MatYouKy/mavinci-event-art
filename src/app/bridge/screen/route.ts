import { NextResponse } from 'next/server';
import { ScreenError, requestIp, screenFile, screenIpAllowed, screenPairStart, screenPairStatus, screenPing, screenState } from '@/lib/screens/screens.server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * Strona ekranu TV `/ekran` (u564) — bez logowania (sama strona nie pokazuje danych przed sparowaniem w CRM; opcjonalnie
 * tylko z sieci biura — `SCREEN_ALLOWED_IPS`): POST op=pairStart | pairStatus {screenId, token} |
 * ping {screenId, secret} | state {screenId, secret} | file {screenId, secret, fileId}. Szczegóły: `screens.server.ts`.
 */

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(request: Request) {
  const ip = requestIp(request);
  if (!screenIpAllowed(ip)) return json({ error: 'Ten ekran działa tylko w sieci firmy Mavinci.', blocked: true }, 403);
  let body: Record<string, any>;
  try {
    const text = await request.text();
    if (text.length > 10_000) return json({ error: 'Za duże zapytanie.' }, 413);
    body = JSON.parse(text || '{}');
  } catch {
    return json({ error: 'Nieprawidłowe dane.' }, 400);
  }
  try {
    switch (String(body.op || '')) {
      case 'pairStart': return json(await screenPairStart(ip, request.headers.get('user-agent') || ''));
      case 'pairStatus': return json(await screenPairStatus(body));
      case 'ping': return json(await screenPing(body, ip));
      case 'state': return json(await screenState(body));
      case 'file': return json(await screenFile(body));
      default: return json({ error: 'Nieznana operacja.' }, 400);
    }
  } catch (error) {
    if (error instanceof ScreenError) return json({ error: error.message, ...(error.code ? { code: error.code } : {}) }, error.status);
    console.error('[screen]', error);
    return json({ error: 'Ekran nie może teraz pobrać danych.' }, 500);
  }
}
