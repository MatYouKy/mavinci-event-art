import { nativeContext, nativeJson, nativeUnauthorized } from '@/lib/native/auth';
import {
  EXTERNAL_MAX_FILE_BYTES,
  EXTERNAL_MAX_PAGE_BYTES,
  EXTERNAL_MAX_PAGES,
  ExternalDocumentError,
  externalDocumentDelete,
  externalDocumentDiscard,
  externalDocumentGet,
  externalDocumentDuplicates,
  externalDocumentRead,
  externalDocumentSave,
  externalDocumentSetup,
  externalDocumentUpload,
} from '@/lib/native/financeExternal';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/*
 * „Dodaj dokument spoza KSeF” w aplikacji na Maca (`src/lib/native/financeExternal.ts`) — token pracownika, uprawnienia jak w CRM
 * („Zarządzanie finansami” działalności).
 * GET op=setup — działalności, kategorie kosztów, zapisani wystawcy, rodzaje dokumentów, limity plików |
 *   duplicates&companyId&sellerNip&sellerName&number&date&gross&currency — możliwe duplikaty wpisanych danych (odczyt, więc
 *   działa też w trybie testowym).
 * POST multipart ?op=upload (pole `company` i `files` — jeden PDF / zdjęcie albo kilka zdjęć stron) — zapis pliku, odczyt AI
 *   i duplikaty odczytanego dokumentu.
 * POST JSON op=read {companyId, path} — ponowny odczyt | discard {path} — plik bez dokumentu | save {data, path?,
 *   allowDuplicate?} — `saved: false` z listą duplikatów, gdy dokument już jest (w KSeF albo ten sam numer i wystawca)
 *   i nie potwierdzono „Zapisz mimo to”; z `id` — zmiana istniejącego dokumentu (`removeFile` — bez pliku) | delete {id}.
 * GET op=document&id — dokument do edycji albo jako wzór kopii (u546).
 */

type Row = Record<string, unknown>;

function failure(error: unknown, fallback: string) {
  if (error instanceof ExternalDocumentError) return nativeJson({ error: error.message }, error.status);
  console.error('[native-finance-external]', error instanceof Error ? error.message : 'error');
  return nativeJson({ error: fallback }, 500);
}

export async function GET(request: Request) {
  const ctx = await nativeContext(request);
  if (!ctx) return nativeUnauthorized();
  try {
    const params = new URL(request.url).searchParams;
    const op = params.get('op') || 'setup';
    if (op === 'setup') return nativeJson(await externalDocumentSetup(ctx));
    if (op === 'duplicates') return nativeJson(await externalDocumentDuplicates(ctx, Object.fromEntries(params.entries())));
    if (op === 'document') return nativeJson(await externalDocumentGet(ctx, params.get('id')));
    return nativeJson({ error: 'Nieznana operacja.' }, 400);
  } catch (error) {
    return failure(error, 'Nie udało się przygotować formularza dokumentu.');
  }
}

export async function POST(request: Request) {
  const ctx = await nativeContext(request);
  if (!ctx) return nativeUnauthorized();
  const params = new URL(request.url).searchParams;
  const type = (request.headers.get('content-type') || '').toLowerCase();
  try {
    if (type.startsWith('multipart/form-data')) {
      if ((params.get('op') || '') !== 'upload') return nativeJson({ error: 'Nieznana operacja.' }, 400);
      let form: FormData;
      try {
        form = await request.formData();
      } catch {
        return nativeJson({ error: 'Nie udało się odczytać przesłanych plików. Dodaj je ponownie.' }, 400);
      }
      const entries = form.getAll('files').filter((entry): entry is File => entry instanceof File);
      if (entries.length > EXTERNAL_MAX_PAGES) return nativeJson({ error: `Dokument może mieć najwyżej ${EXTERNAL_MAX_PAGES} stron (zdjęć).` }, 400);
      const limit = entries.length > 1 ? EXTERNAL_MAX_PAGE_BYTES : EXTERNAL_MAX_FILE_BYTES;
      if (entries.some((entry) => entry.size > limit)) {
        return nativeJson({ error: entries.length > 1 ? 'Zdjęcie strony jest za duże — najwyżej 15 MB.' : 'Plik jest za duży — najwyżej 20 MB.' }, 413);
      }
      const files = await Promise.all(entries.map(async (entry) => ({ bytes: new Uint8Array(await entry.arrayBuffer()), name: entry.name })));
      return nativeJson(await externalDocumentUpload(ctx, form.get('company'), files));
    }
    const raw = await request.text();
    if (raw.length > 200_000) return nativeJson({ error: 'Za duże dane.' }, 413);
    let body: Row;
    try {
      const parsed: unknown = raw ? JSON.parse(raw) : {};
      body = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Row : {};
    } catch {
      return nativeJson({ error: 'Nieprawidłowe dane.' }, 400);
    }
    switch (String(body.op || params.get('op') || '')) {
      case 'read':
        return nativeJson(await externalDocumentRead(ctx, body));
      case 'discard':
        return nativeJson(await externalDocumentDiscard(ctx, body));
      case 'save':
        return nativeJson(await externalDocumentSave(ctx, body));
      case 'delete':
        return nativeJson(await externalDocumentDelete(ctx, body));
      default:
        return nativeJson({ error: 'Nieznana operacja.' }, 400);
    }
  } catch (error) {
    return failure(error, 'Serwer nie wykonał operacji.');
  }
}
