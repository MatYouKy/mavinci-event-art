import { nativeContext, nativeJson, nativeUnauthorized, readJson } from '@/lib/native/auth';
import { requestOrigin } from '@/lib/native/desktopRelease';
import { GRAPHIC_MAX_BYTES } from '@/lib/CRM/visualizations/visualizationScene';
import {
  VisualizationError, assignVisualization, buildVisualization, createVisualization, deleteDecorComposition, deleteDecorShape, deleteVisualization,
  deleteVisualizationBlock, duplicateVisualization, getVisualization, listVisualizations, renameVisualizationBlock, saveDecorComposition,
  saveDecorShape, saveVisualizationBlock, sendVisualizationToEvent, shareVisualization, updateVisualization, updateVisualizationPower,
  uploadVisualizationGraphic, prepareVisualizationVideo, finishVisualizationVideo,
  visualizationBlocks, visualizationCatalog, visualizationDecor, visualizationEquipmentSearch, visualizationLinks, visualizationLocations,
  visualizationBuildState, visualizationOwners,
} from '@/lib/native/visualizations';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * Wizualizacje (osobna sekcja menu; CRM i Mac). GET: `op=list` (domyślnie; `offerId` — przypięte do oferty, `locationId` —
 * w tej lokalizacji; każda pozycja z przypisanym pracownikiem i `isPublic`), `op=get&id=…`,
 * `op=catalog` (sprzęt z katalogu wizualizatora), `op=equipment&q=…` (sprzęt bez wpisu — „inny element”), `op=locations`
 * (lokalizacje z salami i rzutami; `offerId` — podpowiedź z oferty), `op=links&q=…` (oferty i eventy do przypięcia). POST JSON `op`: `create`, `update` (scena z `revision`), `delete`,
 * `duplicate`, `build` (przeliczenie w wizualizatorze — do kilku minut), `send` (pliki do eventu), `share` (link dla klienta);
 * `update` z `venue` zmienia salę (rzut i części albo lokalizacja i sala z wymiarów / kształtu); `power` — źródła prądu
 * w lokalizacji (`place`, `unplace`, `add`; administrator albo `locations_manage`). Biblioteka grup (migracja 20261212220000):
 * GET `op=blocks` (zapisane grupy z elementami i katalogiem), POST `block_save` (`name`, `items`, `groupNames` — układ grupy
 * względem osi sceny), `block_rename` (`id`, `name`), `block_delete` (`id`). Kompozycje dekoracji (migracja 20261212230000):
 * GET `op=decor` (kształty sprzętu, biblioteka kompozycji, katalog), POST `composition_save` (`id` — zmiana, `name`, `config`),
 * `composition_delete` (`id`), `decor_shape_save` (`equipmentId`, `template`, `sizeCm`, `diameterCm`, `color`, `note`;
 * administrator albo „Magazyn — zarządzanie”), `decor_shape_delete` (`equipmentId`). Przypisanie i wizualizacje publiczne
 * (migracja 20261212240000): `update` z `isPublic`, GET `op=owners` (pracownicy do przypisania), POST `assign` (`id`,
 * `ownerId`), `duplicate` z `name` i `offerId` („Zacznij od tej” — kopia przypisana do siebie). Grafiki na ekranach (u398):
 * POST `?op=graphic&id=…` z plikiem PNG w treści (`Content-Type: image/png`, do 12 MB) → `path` do `params.image` i `url`;
 * `get` zwraca `visualization.graphics` (ścieżka → podpisany adres).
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
      case 'list': return nativeJson(await listVisualizations(ctx, params.get('offerId'), params.get('locationId')));
      case 'owners': return nativeJson(await visualizationOwners(ctx));
      case 'get': return nativeJson(await getVisualization(ctx, params.get('id') || '', requestOrigin(request)));
      case 'build_state': return nativeJson(await visualizationBuildState(ctx, params.get('id') || ''));
      case 'catalog': return nativeJson(await visualizationCatalog(ctx));
      case 'equipment': return nativeJson(await visualizationEquipmentSearch(ctx, params.get('q') || '', params.get('all') === '1'));
      case 'locations': return nativeJson(await visualizationLocations(ctx, params.get('offerId')));
      case 'links': return nativeJson(await visualizationLinks(ctx, params.get('q') || ''));
      case 'blocks': return nativeJson(await visualizationBlocks(ctx));
      case 'decor': return nativeJson(await visualizationDecor(ctx));
      default: return nativeJson({ error: 'Nieznana operacja.' }, 400);
    }
  } catch (error) {
    return failure(error, 'Nie udało się pobrać wizualizacji.');
  }
}

export async function POST(request: Request) {
  const ctx = await nativeContext(request);
  if (!ctx) return nativeUnauthorized();
  const query = new URL(request.url).searchParams;
  if (query.get('op') === 'graphic') {
    // Grafika na ekran: sam plik PNG w treści (bez JSON).
    try {
      const declared = Number(request.headers.get('content-length') || 0);
      if (declared > GRAPHIC_MAX_BYTES) return nativeJson({ error: 'Grafika jest za duża (najwyżej 12 MB po przygotowaniu).' }, 413);
      const bytes = new Uint8Array(await request.arrayBuffer());
      return nativeJson(await uploadVisualizationGraphic(ctx, query.get('id') || '', bytes));
    } catch (error) {
      return failure(error, 'Nie udało się zapisać grafiki.');
    }
  }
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
      case 'assign': return nativeJson(await assignVisualization(ctx, body));
      case 'build': return nativeJson(await buildVisualization(ctx, body));
      case 'send': return nativeJson(await sendVisualizationToEvent(ctx, body));
      case 'share': return nativeJson(await shareVisualization(ctx, body, requestOrigin(request)));
      case 'power': return nativeJson(await updateVisualizationPower(ctx, body));
      case 'block_save': return nativeJson(await saveVisualizationBlock(ctx, body));
      case 'block_rename': return nativeJson(await renameVisualizationBlock(ctx, body));
      case 'block_delete': return nativeJson(await deleteVisualizationBlock(ctx, body));
      case 'composition_save': return nativeJson(await saveDecorComposition(ctx, body));
      case 'composition_delete': return nativeJson(await deleteDecorComposition(ctx, body));
      case 'decor_shape_save': return nativeJson(await saveDecorShape(ctx, body));
      case 'decor_shape_delete': return nativeJson(await deleteDecorShape(ctx, body));
      case 'video_upload': return nativeJson(await prepareVisualizationVideo(ctx, body));
      case 'video_done': return nativeJson(await finishVisualizationVideo(ctx, body));
      default: return nativeJson({ error: 'Nieznana operacja.' }, 400);
    }
  } catch (error) {
    return failure(error, 'Nie udało się zapisać wizualizacji.');
  }
}
