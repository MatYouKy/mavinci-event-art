import { nativeContext, nativeJson, nativeUnauthorized, readJson } from '@/lib/native/auth';
import { DeviceSessionError } from '@/lib/native/deviceSession.server';
import {
  WhiteboardError, whiteboardAddFile, whiteboardArchive, whiteboardCreate, whiteboardFile, whiteboardGet, whiteboardLinks, whiteboardList,
  whiteboardSave, whiteboardSession, whiteboardUpdate, whiteboardTasks, whiteboardMember } from '@/lib/whiteboards/whiteboards.server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/*
 * Tablice (u562) dla CRM, Maca i aplikacji mobilnej:
 * GET op=list[&meetingId|&eventId|&q] | links (spotkania i eventy do podpięcia) | board&id | file&id&fileId;
 * POST op=create {title?, visibility?, meetingId?, eventId?, reuse?} | save {id, elements, appState?} |
 * update {id, title?, visibility?, meetingId?, eventId?} | archive {id} | file {id, fileId, mimeType, dataURL} |
 * session (Mac, tablet — osobna sesja dla strony `/tablica/<id>`). Zmiany na żywo: kanał Realtime `whiteboard:<id>`.
 */

const failure = (message: string, status = 400) => nativeJson({ error: message }, status);
const handle = (error: unknown, fallback: string) => {
  if (error instanceof WhiteboardError || error instanceof DeviceSessionError) return failure(error.message, error.status);
  console.error('[native-whiteboards]', error);
  return failure(fallback, 500);
};

export async function GET(request: Request) {
  const ctx = await nativeContext(request);
  if (!ctx) return nativeUnauthorized();
  const params = new URL(request.url).searchParams;
  try {
    switch (params.get('op')) {
      case 'list': return nativeJson(await whiteboardList(ctx, params));
      case 'links': return nativeJson(await whiteboardLinks(ctx));
      case 'board': return nativeJson(await whiteboardGet(ctx, params));
      case 'file': return nativeJson(await whiteboardFile(ctx, params));
      case 'tasks': return nativeJson(await whiteboardTasks(ctx, params));
      default: return failure('Nieznana operacja.');
    }
  } catch (error) {
    return handle(error, 'Nie udało się pobrać tablicy.');
  }
}

export async function POST(request: Request) {
  const ctx = await nativeContext(request);
  if (!ctx) return nativeUnauthorized();
  let body: Record<string, any>;
  try {
    body = await readJson(request, 9_000_000);
  } catch {
    return failure('Nieprawidłowe dane albo za duża tablica.', 413);
  }
  try {
    switch (String(body.op || '')) {
      case 'create': return nativeJson(await whiteboardCreate(ctx, body));
      case 'save': return nativeJson(await whiteboardSave(ctx, body));
      case 'update': return nativeJson(await whiteboardUpdate(ctx, body));
      case 'archive': return nativeJson(await whiteboardArchive(ctx, body));
      case 'file': return nativeJson(await whiteboardAddFile(ctx, body));
      case 'session': return nativeJson(await whiteboardSession(ctx));
      case 'member': return nativeJson(await whiteboardMember(ctx, body));
      default: return failure('Nieznana operacja.');
    }
  } catch (error) {
    return handle(error, 'Nie udało się zapisać tablicy.');
  }
}
