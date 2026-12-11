import { NextRequest, NextResponse } from 'next/server';
import { acceptSharedScreens } from '@/lib/visualizations/visualizationShare.server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };

/**
 * Link dla klienta do wizualizacji (`/wizualizacja/<token>`, u496): „Akceptuję materiał i skalę” w sekcji „Ekran LED — materiał
 * i skala” — token linku, imię i nazwisko, skrót treści ekranów, które klient widział (`acceptSharedScreens`).
 */
export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 4000) throw new Error('too_large');
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    body = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return NextResponse.json({ error: 'Nieprawidłowe dane.' }, { status: 400, headers });
  }
  try {
    const result = await acceptSharedScreens(String(body.token || ''), body.name, body.signature);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status, headers });
    return NextResponse.json({ ok: true, approval: result.approval }, { headers });
  } catch (error) {
    console.error('[visualization-share] screens', error);
    return NextResponse.json({ error: 'Nie udało się zapisać akceptacji — spróbuj ponownie za chwilę.' }, { status: 500, headers });
  }
}
