import { NextRequest, NextResponse } from 'next/server';
import {
  VOICE_AUDIO_MAX, VOICE_AUDIO_TYPES, shortcutEmployee, voiceCapture, voiceQuota, voiceTranscribe,
} from '@/lib/voice/voiceCapture.server';
import { invalidateVoiceRecord } from '@/lib/voice/voiceInvalidate.server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 90;

const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };

const failed = (speech: string, status = 200) => NextResponse.json({
  status: 'failed', kind: null, requestId: null, speech, question: '', options: [], record: null, transcript: '',
}, { status, headers });

/**
 * „Stuknij i mów” na Apple Watch (u394, `docs/voice-capture.md`): nagranie z komplikacji Mavinci → rozpoznanie mowy
 * (OpenAI, po polsku) → szybki wpis jak `/bridge/public/voice` (spotkanie, zadanie albo zapytanie — rodzaj rozpozna serwer).
 * Nagłówek `Authorization: Bearer <osobisty klucz>` (klucz „Apple Watch”), `x-mavinci-client: watch`, treść — samo nagranie
 * (`Content-Type: audio/mp4` — AAC z zegarka, także WAV, WebM, OGG, MP3, FLAC; do 8 MB). Odpowiedź jak `/bridge/public/voice`
 * (`status`, `speech`, `question`, `options`, `requestId`) i `transcript` — co usłyszano. Wybór terminu — `/bridge/public/voice`
 * z `{ option, requestId }`. Limity jak dla wpisu głosem, sprawdzane przed rozpoznaniem nagrania.
 */
export async function POST(request: NextRequest) {
  const key = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') || '')?.[1] || '';
  const watch = request.headers.get('x-mavinci-client') === 'watch';
  const type = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const ext = VOICE_AUDIO_TYPES[type];
  if (!ext) return failed('Nieobsługiwany format nagrania.', 415);
  if (Number(request.headers.get('content-length') || 0) > VOICE_AUDIO_MAX) return failed('Nagranie jest za długie — powiedz wpis krócej.', 413);
  try {
    const employeeId = await shortcutEmployee(key);
    if (!employeeId) return failed('Klucz zegarka jest nieprawidłowy albo wyłączony. Otwórz Mavinci na iPhonie — połączy zegarek ponownie.', 401);
    const audio = new Uint8Array(await request.arrayBuffer());
    if (audio.byteLength > VOICE_AUDIO_MAX) return failed('Nagranie jest za długie — powiedz wpis krócej.', 413);
    if (audio.byteLength < 512) return failed('Nie usłyszałem wypowiedzi. Spróbuj jeszcze raz.');
    const limited = await voiceQuota(employeeId);
    if (limited) return failed(limited);
    const transcript = await voiceTranscribe(audio, ext);
    if (!transcript) return failed('Nie usłyszałem wypowiedzi. Spróbuj jeszcze raz.');
    const result = await voiceCapture({ employeeId, text: transcript, source: watch ? 'watch' : 'shortcut' });
    invalidateVoiceRecord(result);
    return NextResponse.json({ ...result, transcript }, { headers });
  } catch (error) {
    console.error('[voice-audio]', error instanceof Error ? error.message : error);
    return failed('Nie udało się rozpoznać nagrania. Spróbuj ponownie albo podyktuj wpis w aplikacji.', 503);
  }
}
