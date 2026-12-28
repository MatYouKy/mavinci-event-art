import { nativeContext, nativeJson, nativeUnauthorized, readJson } from '@/lib/native/auth';
import {
  assetCreate, assetDelete, assetDetail, assetFinish, assetImport, assetUpdate, assetUpload, consentSave, eventImages, eventsPicker,
  libraryList, materialPhotos, materialsPicker, portfolioPicker,
} from '@/lib/social/socialAssets.server';
import { httpStatus, isUuid } from '@/lib/social/socialCommon.server';
import {
  assistPost, brandbookOptions, createPost, deletePlace, deletePost, duplicatePost, graphicOverlay, notificationPreferences, postPackage,
  publishNow, publishStory, refreshComments, renderPost, replyComment, saveNotificationPreferences, savePlace, socialAccountSearch,
  socialPlaceSearch, socialPlaces,
  savePost, saveSettings, saveTemplate, schedulePost, schedulePublication, socialComments, socialHome, socialPost, suggestPost,
  transitionPost,
} from '@/lib/social/socialPosts.server';
import {
  generateReport, refreshBrandStats, refreshCompanyMetrics, refreshPostMetrics, saveBrandTermsStats, socialStats,
} from '@/lib/social/socialReport.server';
import { archiveLayout, deleteLayout, saveLayout, socialLayouts } from '@/lib/social/socialLayouts.server';
import {
  BRAND_IMAGE_MAX_BYTES, brandImage, brandSettings, saveBrandProfile, saveSiteShare, setFacebookPicture,
} from '@/lib/social/socialAppearance.server';
import { pdfContentDisposition } from '@/lib/print/pdfRenderer.server';
import { SOCIAL_LIMITS } from '@/lib/social/socialShared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/*
 * Marketing → „Social media” — jedno API dla web CRM (`x-mavinci-client: web`), aplikacji na Maca i telefonu.
 * Token pracownika (Bearer), RLS i funkcje bazy jak w przeglądarce (`src/lib/social/*`).
 * GET op=home&company&from&to | post&id | library&company&status&event&consent&used&q&offset&limit | asset&id |
 *   events&company&q | eventImages&event | portfolio&q | brandbook&company | package&id (ZIP: grafiki + opis.txt) |
 *   materials&company (marki, foldery i albumy Materiałów) | materialPhotos&company&album|folder|materialCompany&q&offset
 *   (zdjęcia Materiałów z `assetId`, gdy zdjęcie jest już w bibliotece marki) — „Z Materiałów”, u501 |
 *   comments&post | comments&company&filter=unanswered (wątki komentarzy Facebook i Instagram) |
 *   stats&company&days=7|28|90&report (zakładka „Statystyki” i raport tygodniowy „Trendy i rekomendacje”) |
 *   appearance&company&refresh=1 (wygląd marki: zdjęcie profilowe, dane kont z Meta, link do strony www — `socialAppearance.server.ts`) |
 *   placeSearch&company&q (podpowiedzi lokalizacji: lista marki, wcześniejsze posty, Lokalizacje CRM — u576, Facebook,
 *   wklejony link — u504; zapis miejsca: placeSave {companyId, facebook, name, locationId?, instagram?}) |
 *   accountSearch&company&q&event&lookup=1 (podpowiedzi kont Instagram; `lookup` — sprawdzenie pełnej nazwy w Instagramie — u504).
 * POST ?op=upload&id=<zdjęcie> — bajty zdjęcia (po assetCreate; Mac i telefon).
 * POST ?op=brandImage&company&kind=profile|share — bajty obrazu (do 15 MB) → publiczne adresy (zapis: brandProfile / siteShare).
 * POST JSON op=brandProfile {companyId, imageUrl, iconUrl, applyToSite} | facebookPicture {companyId} |
 *   siteShare {companyId, title, description, imageUrl, iconUrl} — wygląd marki i linku do strony www.
 * POST JSON op=createPost {companyId, channels, scheduledAt, eventId, assetId, formats, headline, subline, title, graphicStyle, kicker} |
 *   savePost {id, updatedAt, …pola, variants[{format, assetId, crop, headline, subline, style, kicker}], render} | renderPost {id} |
 *   overlay {companyId, templateId, format, headline, subline, style, kicker} → PNG: warstwa grafiki bez zdjęcia (podgląd kadru
 *   na żywo i miniatury stylów na Macu) |
 *   transition {id, action, revision, note, url} | schedule {id, updatedAt, scheduledAt} | duplicate {id} | deletePost {id} |
 *   suggest {id} | assist {id, mode: write | rewrite | hashtags, topic, goal, tone, length, rewrite, instruction, usePhoto,
 *   caption, hashtags, headline, subline, eventId, assetId, channels} (asystent AI — wynik bez zapisu w poście) | assetCreate {companyId, eventId, fileName, mimeType, bytes, source, durationMs?} (wideo MP4 / MOV — także uploadUrl, posterUploadUrl; u506) | assetFinish {id, poster?, durationMs?, width?, height?} |
 *   assetImport {companyId, eventFileId | portfolioProjectId + imageUrl | materialFileId} | assetUpdate {id, updatedAt, …} | assetDelete {id} |
 *   consent {eventId | organizationId, status, channels, note} | settings {companyId, …} | template {companyId, id?, …, defaultStyle} |
 *   schedulePublication {id, scheduledAt, revision} | publishNow {id, revision} (publikacja w Meta, wynik w `publishResult`) |
 *   publishStory {id, revision} (relacja bez akceptacji — osoba z uprawnieniem „Publikacja”, u505) |
 *   commentsRefresh {postId | companyId, filter} | reply {commentId, message, scope: post | company, filter} |
 *   metricsRefresh {postId} → karta posta | metricsRefresh {companyId, days, report} → statystyki |
 *   reportGenerate {companyId, weekStart?, days} (twórca treści; raport za poprzedni albo wskazany tydzień) → statystyki |
 *   brandRefresh {companyId, days, report} („Zainteresowanie marką”: Google i Meta marki) → statystyki |
 *   brandTerms {companyId, terms: string[], days, report} (frazy marki liczone w Google; [] — domyślne) → statystyki.
 */

const failure = (message: string, status = 400) => nativeJson({ error: message }, status);
const errorText = (error: unknown, fallback: string) => {
  const status = httpStatus(error);
  const message = (error as { message?: string } | null)?.message;
  return status >= 500 && !(error as { status?: number })?.status ? fallback : message || fallback;
};

export async function GET(request: Request) {
  const ctx = await nativeContext(request);
  if (!ctx) return nativeUnauthorized();
  const url = new URL(request.url);
  const params = url.searchParams;
  const id = params.get('id') || '';
  try {
    switch (params.get('op')) {
      case 'home':
        return nativeJson(await socialHome(ctx, params));
      case 'post':
        if (!isUuid(id)) return failure('Nie znaleziono posta.', 404);
        return nativeJson(await socialPost(ctx, id));
      case 'library':
        return nativeJson(await libraryList(ctx, params));
      case 'asset':
        if (!isUuid(id)) return failure('Nie znaleziono zdjęcia.', 404);
        return nativeJson(await assetDetail(ctx, id));
      case 'events':
        return nativeJson(await eventsPicker(ctx, params));
      case 'eventImages':
        return nativeJson(await eventImages(ctx, params.get('event') || ''));
      case 'materials':
        return nativeJson(await materialsPicker(ctx, params));
      case 'materialPhotos':
        return nativeJson(await materialPhotos(ctx, params));
      case 'portfolio':
        return nativeJson(await portfolioPicker(ctx, params));
      case 'brandbook':
        return nativeJson(await brandbookOptions(ctx, params.get('company') || ''));
      case 'comments':
        return nativeJson(await socialComments(ctx, params));
      case 'places':
        return nativeJson(await socialPlaces(ctx, params));
      case 'placeSearch':
        return nativeJson(await socialPlaceSearch(ctx, params));
      case 'accountSearch':
        return nativeJson(await socialAccountSearch(ctx, params));
      case 'notificationPreferences':
        return nativeJson(await notificationPreferences(ctx));
      case 'layouts':
        return nativeJson(await socialLayouts(ctx, params.get('company') || '', params.get('template')));
      case 'stats':
        return nativeJson(await socialStats(ctx, params));
      case 'appearance':
        return nativeJson(await brandSettings(ctx, params.get('company'), params.get('refresh') === '1'));
      case 'package': {
        if (!isUuid(id)) return failure('Nie znaleziono posta.', 404);
        const { fileName, zip } = await postPackage(ctx, id);
        return new Response(new Uint8Array(zip), {
          headers: {
            'Content-Type': 'application/zip',
            'Content-Disposition': pdfContentDisposition(fileName, true),
            'Cache-Control': 'private, no-store',
          },
        });
      }
      default:
        return failure('Nieznana operacja.');
    }
  } catch (error) {
    if (httpStatus(error) >= 500) console.error('[native-social]', error);
    return failure(errorText(error, 'Nie udało się załadować social media.'), httpStatus(error));
  }
}

export async function POST(request: Request) {
  const ctx = await nativeContext(request);
  if (!ctx) return nativeUnauthorized();
  const url = new URL(request.url);
  // Plik zdjęcia (Mac, telefon): POST ?op=upload&id=<zdjęcie>, treść — bajty JPEG / PNG / WebP (do 40 MB).
  if (url.searchParams.get('op') === 'upload') {
    const id = url.searchParams.get('id') || '';
    if (!isUuid(id)) return failure('Nie znaleziono zdjęcia.', 404);
    if (Number(request.headers.get('content-length') || 0) > SOCIAL_LIMITS.uploadBytes) return failure('Zdjęcie może mieć najwyżej 40 MB.', 413);
    try {
      return nativeJson(await assetUpload(ctx, id, Buffer.from(await request.arrayBuffer())));
    } catch (error) {
      if (httpStatus(error) >= 500) console.error('[native-social] upload', error);
      return failure(errorText(error, 'Nie udało się wgrać zdjęcia.'), httpStatus(error));
    }
  }
  // Zdjęcie profilowe marki albo miniaturka linku do strony: POST ?op=brandImage&company&kind=profile|share (do 15 MB).
  if (url.searchParams.get('op') === 'brandImage') {
    if (Number(request.headers.get('content-length') || 0) > BRAND_IMAGE_MAX_BYTES) return failure('Obraz może mieć najwyżej 15 MB.', 413);
    try {
      const bytes = Buffer.from(await request.arrayBuffer());
      return nativeJson(await brandImage(ctx, url.searchParams.get('company'), url.searchParams.get('kind'), bytes));
    } catch (error) {
      if (httpStatus(error) >= 500) console.error('[native-social] brandImage', error);
      return failure(errorText(error, 'Nie udało się zapisać obrazu.'), httpStatus(error));
    }
  }
  let body: Record<string, any>;
  try {
    body = await readJson(request, 2_000_000);
  } catch {
    return failure('Nieprawidłowe dane.');
  }
  const op = String(body.op || '');
  const id = String(body.id || '');
  try {
    switch (op) {
      case 'createPost':
        return nativeJson(await createPost(ctx, body));
      case 'savePost':
        return nativeJson(await savePost(ctx, body));
      case 'renderPost':
        return nativeJson(await renderPost(ctx, id));
      case 'overlay':
        return new Response(new Uint8Array(await graphicOverlay(ctx, body)), {
          headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=600' },
        });
      case 'transition':
        return nativeJson(await transitionPost(ctx, body));
      case 'schedule':
        return nativeJson(await schedulePost(ctx, body));
      case 'duplicate':
        return nativeJson(await duplicatePost(ctx, id));
      case 'deletePost':
        return nativeJson(await deletePost(ctx, id));
      case 'suggest':
        return nativeJson(await suggestPost(ctx, id));
      case 'assist':
        return nativeJson(await assistPost(ctx, body));
      case 'assetCreate':
        return nativeJson(await assetCreate(ctx, body));
      case 'assetFinish':
        if (!isUuid(id)) return failure('Nie znaleziono zdjęcia.', 404);
        return nativeJson(await assetFinish(ctx, id, undefined, body));
      case 'assetImport':
        return nativeJson(await assetImport(ctx, body));
      case 'assetUpdate':
        return nativeJson(await assetUpdate(ctx, body));
      case 'assetDelete':
        return nativeJson(await assetDelete(ctx, id));
      case 'consent':
        return nativeJson(await consentSave(ctx, body));
      case 'settings':
        return nativeJson(await saveSettings(ctx, body));
      case 'template':
        return nativeJson(await saveTemplate(ctx, body));
      case 'schedulePublication':
        return nativeJson(await schedulePublication(ctx, body));
      case 'publishNow':
        return nativeJson(await publishNow(ctx, body));
      case 'publishStory':
        return nativeJson(await publishStory(ctx, body));
      case 'commentsRefresh':
        return nativeJson(await refreshComments(ctx, body));
      case 'reply':
        return nativeJson(await replyComment(ctx, body));
      case 'placeSave':
        return nativeJson(await savePlace(ctx, body));
      case 'placeDelete':
        return nativeJson(await deletePlace(ctx, body));
      case 'notificationPreferences':
        return nativeJson(await saveNotificationPreferences(ctx, body));
      case 'brandProfile':
        return nativeJson(await saveBrandProfile(ctx, body));
      case 'facebookPicture':
        return nativeJson(await setFacebookPicture(ctx, body));
      case 'siteShare':
        return nativeJson(await saveSiteShare(ctx, body));
      case 'metricsRefresh':
        if (isUuid(body.postId)) {
          await refreshPostMetrics(ctx, String(body.postId).toLowerCase());
          return nativeJson(await socialPost(ctx, String(body.postId).toLowerCase()));
        }
        return nativeJson(await refreshCompanyMetrics(ctx, body));
      case 'reportGenerate':
        return nativeJson(await generateReport(ctx, body));
      case 'brandRefresh':
        return nativeJson(await refreshBrandStats(ctx, body));
      case 'brandTerms':
        return nativeJson(await saveBrandTermsStats(ctx, body));
      case 'saveLayout':
        return nativeJson(await saveLayout(ctx, body));
      case 'archiveLayout':
        return nativeJson(await archiveLayout(ctx, body));
      case 'deleteLayout':
        return nativeJson(await deleteLayout(ctx, body));
      default:
        return failure('Nieznana operacja.');
    }
  } catch (error) {
    if (httpStatus(error) >= 500) console.error('[native-social]', op, error);
    return failure(errorText(error, 'Nie udało się zapisać zmian w social media.'), httpStatus(error));
  }
}
