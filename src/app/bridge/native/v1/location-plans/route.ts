import { nativeContext, nativeJson, nativeUnauthorized, readJson } from '@/lib/native/auth';
import { deleteLocationPlan, listLocationPlans, renameLocationPlan, uploadLocationPlan } from '@/lib/native/locationPlans';
import { LOCATION_PLAN_MAX_MB, LOCATION_PLAN_SCALE_MAX, LOCATION_PLAN_SCALE_MIN, locationPlanScale } from '@/lib/CRM/locations/locationPlans';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * Rzuty obiektu w lokalizacji (CRM, Mac): lista (`GET ?locationId=…`), wgranie (`POST ?op=upload&locationId=…&name=…`, plik
 * w treści żądania, nazwa w nagłówku `X-Filename`; PDF bez opisanych wymiarów — błąd z `needsScale: true`, ponowne wgranie
 * z `&skala=N` dla rysunku 1:N), zmiana nazwy (`op=rename`) i usunięcie (`op=delete`). Tokenem pracownika — RLS jak w CRM.
 * Pliki przetwarza wizualizator na serwerze (`cadService.ts`).
 */

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const failure = (message: string, status = 400, extra: Record<string, unknown> = {}) =>
  nativeJson({ error: message, ...extra }, status);
const errorText = (error: unknown, fallback: string) =>
  (error as { message?: string })?.message || (typeof error === 'string' ? error : fallback);

export async function GET(request: Request) {
  const ctx = await nativeContext(request);
  if (!ctx) return nativeUnauthorized();
  const locationId = new URL(request.url).searchParams.get('locationId') || '';
  if (!uuid.test(locationId)) return failure('Nieprawidłowa lokalizacja.');
  try {
    return nativeJson({ plans: await listLocationPlans(ctx, locationId) });
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'PGRST205' || code === '42P01') return nativeJson({ plans: [], unavailable: true });
    console.error('[native-location-plans]', error);
    return failure(errorText(error, 'Nie udało się pobrać rzutów.'), 500);
  }
}

export async function POST(request: Request) {
  const ctx = await nativeContext(request);
  if (!ctx) return nativeUnauthorized();
  const url = new URL(request.url);
  if (url.searchParams.get('op') === 'upload') {
    const locationId = url.searchParams.get('locationId') || '';
    if (!uuid.test(locationId)) return failure('Nieprawidłowa lokalizacja.');
    let filename = '';
    try {
      filename = decodeURIComponent(request.headers.get('x-filename') || '');
    } catch {
      filename = '';
    }
    filename = Array.from(filename, (ch) => (ch.charCodeAt(0) < 32 || ch === '/' || ch === '\\' ? '_' : ch)).join('').trim();
    const length = Number(request.headers.get('content-length') || 0);
    if (!filename) return failure('Brak pliku.');
    const scaleParam = url.searchParams.get('skala');
    const scale = scaleParam ? locationPlanScale(scaleParam) : null;
    if (scaleParam && scale === null) {
      return failure(`Skala rysunku: liczba od ${LOCATION_PLAN_SCALE_MIN} do ${LOCATION_PLAN_SCALE_MAX} (np. 100 dla 1:100).`);
    }
    if (length > LOCATION_PLAN_MAX_MB * 1024 * 1024) return failure(`${filename} przekracza ${LOCATION_PLAN_MAX_MB} MB.`, 413);
    try {
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (!bytes.byteLength) return failure('Brak pliku.');
      const result = await uploadLocationPlan(ctx, locationId, { name: filename, bytes }, url.searchParams.get('name'), scale);
      if ('error' in result) return failure(result.error, 400, result.needsScale ? { needsScale: true } : {});
      const plans = await listLocationPlans(ctx, locationId);
      return nativeJson({ ok: true, plan: plans.find((plan) => plan.id === result.plan.id) ?? result.plan, plans });
    } catch (error) {
      console.error('[native-location-plans] upload', error);
      return failure(errorText(error, 'Nie udało się przesłać rzutu.'), 500);
    }
  }
  let body: Record<string, any>;
  try {
    body = await readJson(request, 64_000);
  } catch {
    return failure('Nieprawidłowe dane.');
  }
  const id = String(body.id || '');
  if (!uuid.test(id)) return failure('Nieprawidłowy rzut.');
  try {
    if (body.op === 'rename') {
      const problem = await renameLocationPlan(ctx, id, String(body.name || ''));
      return problem ? failure(problem) : nativeJson({ ok: true });
    }
    if (body.op === 'delete') {
      const problem = await deleteLocationPlan(ctx, id);
      return problem ? failure(problem) : nativeJson({ ok: true });
    }
    return failure('Nieznana operacja.');
  } catch (error) {
    console.error('[native-location-plans]', body.op, error);
    return failure(errorText(error, 'Nie udało się zapisać zmian.'), 500);
  }
}
