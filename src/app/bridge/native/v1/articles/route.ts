import { nativeContext, nativeJson, nativeUnauthorized, readJson } from '@/lib/native/auth';
import { httpStatus } from '@/lib/social/socialCommon.server';
import {
  ARTICLE_COVER_MAX_BYTES, articleAssist, articleCover, articleCreate, articleDelete, articleSave, articleStatus, articlesHome,
} from '@/lib/articles/articles.server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 180;

/*
 * Marketing → „Poradniki” (strona /poradniki) — jedno API dla CRM (`x-mavinci-client: web`) i aplikacji na Maca.
 * GET op=home. POST ?op=cover&id — bajty okładki (do 15 MB) → `{coverUrl}`.
 * POST JSON op=create {title, lead?, body?, citySlugs?} | save {id, updatedAt, title, slug, lead, body, coverUrl, coverAlt,
 *   citySlugs} | publish {id} | unpublish {id} | delete {id} | assist {topic, citySlugs?} (szkic AI bez zapisu).
 */

const failure = (message: string, status = 400) => nativeJson({ error: message }, status);
const errorText = (error: unknown, fallback: string) => {
  const status = httpStatus(error);
  if (status >= 500) console.error('[native-articles]', error);
  return status >= 500 && !(error as { status?: number })?.status ? fallback : (error as Error)?.message || fallback;
};

export async function GET(request: Request) {
  const ctx = await nativeContext(request);
  if (!ctx) return nativeUnauthorized();
  const params = new URL(request.url).searchParams;
  try {
    if (params.get('op') === 'home') return nativeJson(await articlesHome(ctx));
    return failure('Nieznana operacja.');
  } catch (error) {
    return failure(errorText(error, 'Nie udało się pobrać poradników.'), httpStatus(error));
  }
}

export async function POST(request: Request) {
  const ctx = await nativeContext(request);
  if (!ctx) return nativeUnauthorized();
  const url = new URL(request.url);
  if (url.searchParams.get('op') === 'cover') {
    if (Number(request.headers.get('content-length') || 0) > ARTICLE_COVER_MAX_BYTES) return failure('Okładka może mieć najwyżej 15 MB.', 413);
    try {
      return nativeJson(await articleCover(ctx, url.searchParams.get('id'), Buffer.from(await request.arrayBuffer())));
    } catch (error) {
      return failure(errorText(error, 'Nie udało się zapisać okładki.'), httpStatus(error));
    }
  }
  let body: Record<string, any>;
  try {
    body = await readJson(request, 400_000);
  } catch {
    return failure('Nieprawidłowe dane.');
  }
  try {
    switch (String(body.op || '')) {
      case 'create': return nativeJson(await articleCreate(ctx, body));
      case 'save': return nativeJson(await articleSave(ctx, body));
      case 'publish': return nativeJson(await articleStatus(ctx, body, true));
      case 'unpublish': return nativeJson(await articleStatus(ctx, body, false));
      case 'delete': return nativeJson(await articleDelete(ctx, body));
      case 'assist': return nativeJson(await articleAssist(ctx, body));
      default: return failure('Nieznana operacja.');
    }
  } catch (error) {
    return failure(errorText(error, 'Nie udało się zapisać poradnika.'), httpStatus(error));
  }
}
