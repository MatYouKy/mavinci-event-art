import { nativeContext, nativeJson, nativeUnauthorized, readJson } from '@/lib/native/auth';
import { invalidateVoiceRecord } from '@/lib/voice/voiceInvalidate.server';
import { SITE } from '@/lib/SEO/site';
import {
  createShortcutKey, revokeShortcutKey, shortcutKeys, shortcutSetup, voiceCapture, voiceChoose, type VoiceReply,
} from '@/lib/voice/voiceCapture.server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/*
 * Szybki wpis głosem w aplikacjach (u354, `docs/voice-capture.md`): „Głosem” w telefonie (`capture`, `choose`) i osobiste
 * klucze skrótu Siri / Apple Watch w Ustawieniach CRM, na Macu i w telefonie (`keys`, `keyCreate`, `keyRevoke`).
 * Tożsamość — sesja pracownika; zapis — te same funkcje bazy co skrót (uprawnienia do rodzaju wpisu sprawdza baza).
 */

const failure = (message: string, status = 400) => nativeJson({ error: message }, status);
const errorText = (error: unknown, fallback: string) => (error as { message?: string })?.message || fallback;

/** Po zapisie — odświeżenie list (Mac, telefon) i odpowiedź. */
function settled(result: VoiceReply) {
  invalidateVoiceRecord(result);
  return nativeJson(result);
}

export async function GET(request: Request) {
  const ctx = await nativeContext(request);
  if (!ctx) return nativeUnauthorized();
  const op = new URL(request.url).searchParams.get('op') || '';
  try {
    if (op === 'keys') return nativeJson({ keys: await shortcutKeys(ctx.employee.id), setup: shortcutSetup(SITE.url) });
    return failure('Nieznana operacja.');
  } catch (error) {
    console.error('[native-voice]', error);
    return failure(errorText(error, 'Nie udało się wczytać kluczy skrótu.'), 500);
  }
}

export async function POST(request: Request) {
  const ctx = await nativeContext(request);
  if (!ctx) return nativeUnauthorized();
  let body: Record<string, unknown>;
  try {
    body = await readJson(request, 16_000);
  } catch {
    return failure('Nieprawidłowe dane.');
  }
  try {
    switch (String(body.op || '')) {
      case 'capture':
        return settled(await voiceCapture({ employeeId: ctx.employee.id, text: body.text, clipboard: body.phone, source: 'app' }));
      case 'choose':
        return settled(await voiceChoose({ employeeId: ctx.employee.id, requestId: body.requestId, option: body.option }));
      case 'keyCreate':
        return nativeJson({ ...(await createShortcutKey(ctx.employee.id, body.label)), setup: shortcutSetup(SITE.url) });
      case 'keyRevoke':
        return nativeJson({ keys: await revokeShortcutKey(ctx.employee.id, body.id), setup: shortcutSetup(SITE.url) });
      default:
        return failure('Nieznana operacja.');
    }
  } catch (error) {
    console.error('[native-voice]', error);
    return failure(errorText(error, 'Nie udało się wykonać operacji.'), 400);
  }
}
