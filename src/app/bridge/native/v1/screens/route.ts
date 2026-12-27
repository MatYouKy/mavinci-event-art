import { nativeContext, nativeJson, nativeUnauthorized, readJson } from '@/lib/native/auth';
import { ScreenError, requestIp, screenPair, screenPreview, screenRemove, screenRename, screenSaveSettings, screenShow, screensForBoard, screensList } from '@/lib/screens/screens.server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * Ekrany TV (u564) w CRM i aplikacjach: GET op=list | forBoard&id; POST op=preview {code} | pair {code, name, otherNetwork?} | show {id, mode, boardId?, week?} |
 * rename {id, name} | remove {id} | settings {id, settings}. Parowanie, nazwy i odłączanie — administrator; przełączanie — każdy pracownik.
 */

const failure = (message: string, status = 400) => nativeJson({ error: message }, status);
const handle = (error: unknown) => {
  if (error instanceof ScreenError) return failure(error.message, error.status);
  console.error('[native-screens]', error);
  return failure('Nie udało się wykonać operacji na ekranie.', 500);
};

export async function GET(request: Request) {
  const ctx = await nativeContext(request);
  if (!ctx) return nativeUnauthorized();
  const params = new URL(request.url).searchParams;
  try {
    switch (params.get('op')) {
      case 'list': return nativeJson(await screensList(ctx));
      case 'forBoard': return nativeJson(await screensForBoard(ctx, String(params.get('id') || '')));
      default: return failure('Nieznana operacja.');
    }
  } catch (error) {
    return handle(error);
  }
}

export async function POST(request: Request) {
  const ctx = await nativeContext(request);
  if (!ctx) return nativeUnauthorized();
  let body: Record<string, any>;
  try { body = await readJson(request, 20_000); } catch { return failure('Nieprawidłowe dane.'); }
  try {
    switch (String(body.op || '')) {
      case 'preview': return nativeJson(await screenPreview(ctx, body, requestIp(request)));
      case 'pair': return nativeJson(await screenPair(ctx, body, requestIp(request)));
      case 'show': return nativeJson(await screenShow(ctx, body));
      case 'rename': return nativeJson(await screenRename(ctx, body));
      case 'remove': return nativeJson(await screenRemove(ctx, body));
      case 'settings': return nativeJson(await screenSaveSettings(ctx, body));
      default: return failure('Nieznana operacja.');
    }
  } catch (error) {
    return handle(error);
  }
}
