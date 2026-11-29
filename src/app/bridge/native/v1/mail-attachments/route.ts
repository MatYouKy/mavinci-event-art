import { nativeContext, nativeJson, nativeUnauthorized } from '@/lib/native/auth';
import { mailAttachmentBrowse, mailAttachmentFailure, mailAttachmentLink } from '@/lib/native/mailAttachments';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/*
 * Załączniki okien wysyłki — okno „Dodaj z Dysku” w CRM (`x-mavinci-client: web`) i na Macu (`src/lib/native/mailAttachments.ts`).
 * GET op=browse&node=<folder>[&event=<event okna>] → {node, title, path, folders, files, note} |
 *   link&id=<event-file:…|material:…|drive:…> → {url, name, mime, size} (podpisany adres; treść pobiera klient).
 * Token pracownika — dostęp jak w Dysku, Materiałach i plikach eventów.
 */

export async function GET(request: Request) {
  const ctx = await nativeContext(request);
  if (!ctx) return nativeUnauthorized();
  const params = new URL(request.url).searchParams;
  try {
    switch (params.get('op')) {
      case 'browse': return nativeJson(await mailAttachmentBrowse(ctx, params.get('node'), params.get('event')));
      case 'link': return nativeJson(await mailAttachmentLink(ctx, params.get('id')));
      default: return nativeJson({ error: 'Nieznana operacja.' }, 400);
    }
  } catch (error) {
    const failure = mailAttachmentFailure(error);
    if (failure.status >= 500) console.error('[native mail-attachments]', error);
    return nativeJson({ error: failure.message }, failure.status);
  }
}
