import { NextRequest, NextResponse } from 'next/server';
import { shortcutEmployee, voiceCapture, voiceChoose } from '@/lib/voice/voiceCapture.server';
import { invalidateVoiceRecord } from '@/lib/voice/voiceInvalidate.server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };

/**
 * Skrót Siri „Zapisz w Mavinci” (iPhone, Apple Watch) i aplikacja Mavinci na Apple Watch (u362, `x-mavinci-client: watch`)
 * — szybki wpis głosem: spotkanie, zadanie albo zapytanie (u354, `docs/voice-capture.md`). Nagłówek
 * `Authorization: Bearer <osobisty klucz>`; treść `{ text, phone? }` albo po pytaniu o termin `{ option, requestId? }`.
 * Odpowiedź: `status`, `speech` (do odczytania), `options` (do wyboru).
 */
export async function POST(request: NextRequest) {
  const key = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') || '')?.[1] || '';
  const watch = request.headers.get('x-mavinci-client') === 'watch';
  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 8000) throw new Error('too_large');
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return NextResponse.json({ status: 'failed', speech: 'Nieprawidłowe dane ze skrótu.', options: [] }, { status: 400, headers });
  }
  try {
    const employeeId = await shortcutEmployee(key);
    if (!employeeId) {
      return NextResponse.json({ status: 'failed', speech: 'Klucz skrótu jest nieprawidłowy albo wyłączony. Utwórz nowy w ustawieniach Mavinci.', options: [] }, { status: 401, headers });
    }
    const result = body.option !== undefined && body.option !== null && body.option !== ''
      ? await voiceChoose({ employeeId, requestId: body.requestId, option: body.option })
      : await voiceCapture({ employeeId, text: body.text, clipboard: body.phone ?? body.clipboard, source: watch ? 'watch' : 'shortcut' });
    invalidateVoiceRecord(result);
    return NextResponse.json(result, { headers });
  } catch (error) {
    console.error('[voice-shortcut]', error instanceof Error ? error.message : error);
    return NextResponse.json({ status: 'failed', speech: 'Nie udało się zapisać. Spróbuj ponownie albo dodaj wpis w aplikacji.', options: [] }, { status: 503, headers });
  }
}
