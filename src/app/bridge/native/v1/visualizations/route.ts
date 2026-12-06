import { nativeContext, nativeJson, nativeUnauthorized, readJson } from '@/lib/native/auth';
import { requestOrigin } from '@/lib/native/desktopRelease';
import {
  VisualizationError, buildVisualization, createVisualization, deleteVisualization, duplicateVisualization, getVisualization,
  listVisualizations, sendVisualizationToEvent, shareVisualization, updateVisualization, visualizationCatalog,
  visualizationEquipmentSearch, visualizationLinks, visualizationLocations,
} from '@/lib/native/visualizations';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * Wizualizacje (Strefa sprzedawcy; CRM i Mac). GET: `op=list` (domyślnie; `offerId` — przypięte do oferty), `op=get&id=…`,
 * `op=catalog` (sprzęt z katalogu wizualizatora), `op=equipment&q=…` (sprzęt bez wpisu — „inny element”), `op=locations`
 * (lokalizacje z salami i rzutami; `offerId` — podpowiedź z oferty), `op=links&q=…` (oferty i eventy do przypięcia). POST JSON `op`: `create`, `update` (scena z `revision`), `delete`,
 * `duplicate`, `build` (przeliczenie w wizualizatorze — do kilku minut), `send` (pliki do eventu), `share` (link dla klienta);
 * `update` z `venue` zmienia salę (rzut i części albo lokalizacja i sala z wymiarów / kształtu).
 * Tokenem pracownika — RLS jak w CRM (migracja 20261212190000, `src/lib/native/visualizations.ts`).
 */

function failure(error: unknown, fallback: string) {
  if (error instanceof VisualizationError) return nativeJson({ error: error.message, ...error.extra }, error.status);
  const code = (error as { code?: string })?.code;
  if (code === 'PGRST205' || code === '42P01') {
    return nativeJson({ error: 'Wizualizacje nie są jeszcze włączone w bazie — uruchom migrację 20261212190000.', unavailable: true }, 503);
  }
  console.error('[native-visualizations]', error);
  return nativeJson({ error: (error as { message?: string })?.message || fallback }, 500);
}

export async function GET(request: Request) {
  const ctx = await nativeContext(request);
  if (!ctx) return nativeUnauthorized();
  const params = new URL(request.url).searchParams;
  const op = params.get('op') || 'list';
  try {
    switch (op) {
      case 'list': return nativeJson(await listVisualizations(ctx, params.get('offerId')));
      case 'get': return nativeJson(await getVisualization(ctx, params.get('id') || '', requestOrigin(request)));
      case 'catalog': return nativeJson(await visualizationCatalog(ctx));
      case 'equipment': return nativeJson(await visualizationEquipmentSearch(ctx, params.get('q') || ''));
      case 'locations': return nativeJson(await visualizationLocations(ctx, params.get('offerId')));
      case 'links': return nativeJson(await visualizationLinks(ctx, params.get('q') || ''));
      default: return nativeJson({ error: 'Nieznana operacja.' }, 400);
    }
  } catch (error) {
    return failure(error, 'Nie udało się pobrać wizualizacji.');
  }
}

export async function POST(request: Request) {
  const ctx = await nativeContext(request);
  if (!ctx) return nativeUnauthorized();
  let body: Record<string, any>;
  try {
    // Scena do 1500 elementów.
    body = await readJson(request, 2_000_000);
  } catch {
    return nativeJson({ error: 'Nieprawidłowe dane.' }, 400);
  }
  try {
    switch (body.op) {
      case 'create': return nativeJson(await createVisualization(ctx, body));
      case 'update': return nativeJson(await updateVisualization(ctx, body));
      case 'delete': return nativeJson(await deleteVisualization(ctx, body));
      case 'duplicate': return nativeJson(await duplicateVisualization(ctx, body));
      case 'build': return nativeJson(await buildVisualization(ctx, body));
      case 'send': return nativeJson(await sendVisualizationToEvent(ctx, body));
      case 'share': return nativeJson(await shareVisualization(ctx, body, requestOrigin(request)));
      default: return nativeJson({ error: 'Nieznana operacja.' }, 400);
    }
  } catch (error) {
    return failure(error, 'Nie udało się zapisać wizualizacji.');
  }
}
