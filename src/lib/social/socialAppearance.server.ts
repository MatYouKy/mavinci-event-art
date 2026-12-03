import 'server-only';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { can, type NativeContext } from '@/lib/native/auth';
import { metaGraph } from '@/lib/marketing/metaGraph.server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin.server';
import { publicStorageUrl } from '@/lib/supabase/projectUrl';
import { SITE } from '@/lib/SEO/site';
import { check, fail, isOwnPublicStorageUrl, requireAccess, sniffImageType, text, uuidOrNull, type Row } from './socialCommon.server';
import { errorMessage, socialMetaAccount, type SocialMetaAccount } from './socialMeta.server';

/*
 * Wygląd marki w sieci (Marketing → Social media → Ustawienia):
 *  - prawdziwe dane kont do podglądów postów — nazwa i zdjęcie profilowe strony Facebook oraz nazwa i zdjęcie profilu
 *    Instagram z Meta (adresy zdjęć z Meta wygasają po kilku dniach, dlatego serwer pyta ponownie co godzinę),
 *  - zdjęcie profilowe marki (kwadrat 1080 px + ikona 512 px w publicznym `site-images/brand/<marka>/`) — w podglądach,
 *    jako zdjęcie strony Facebook (na żądanie; Meta wymaga zadania MANAGE na stronie) i jako ikona strony www,
 *  - link do strony www marki (tylko marka z adresem strony = mavinci.pl i osoby z uprawnieniem „website_edit”):
 *    tytuł i opis strony głównej, miniaturka linku (og:image 1200×630, także domyślna dla podstron bez własnej) i ikona
 *    strony (favicon). Po zapisie prosimy Facebooka o ponowne odczytanie linku (`POST /?id=<adres>&scrape=true`).
 * Instagram nie pozwala zmienić zdjęcia profilowego ani opisu profilu przez API — tylko w aplikacji Instagram.
 */

export type SocialBrandProfile = { name: string; username: string | null; pictureUrl: string | null; link: string | null };
export type SocialBrandAppearance = {
  /** Zdjęcie profilowe marki z ustawień (publiczny adres) i ikona 512 px. */
  profileImageUrl: string | null;
  profileIconUrl: string | null;
  /** Dane z Meta (brak — Meta nie jest połączona albo nie odpowiedziała). */
  facebook: SocialBrandProfile | null;
  instagram: SocialBrandProfile | null;
};
export type SocialSiteShare = {
  url: string; host: string; title: string; description: string; imageUrl: string | null; iconUrl: string | null;
  defaults: { title: string; description: string; imageUrl: string; iconUrl: string };
  updatedAt: string | null;
};
export type SocialBrandSettings = SocialBrandAppearance & {
  /** Link do strony www — tylko marka, której adres strony to strona CRM (inaczej `null`). */
  site: SocialSiteShare | null;
  canEditSite: boolean;
  canSetFacebookPicture: boolean;
  metaConnected: boolean;
};

export const BRAND_IMAGE_MAX_BYTES = 15 * 1024 * 1024;
const PROFILE_TTL = 60 * 60_000;
const PROFILE_RETRY = 10 * 60_000;
const SITE_BUCKET = 'site-images';
const HOME_SLUG = 'home';
const SITE_HOST = new URL(SITE.url).host.replace(/^www\./, '');
const DEFAULT_SHARE_IMAGE = `${SITE.url}/logo-mavinci-crm.png`;
const DEFAULT_ICON = `${SITE.url}/signature.png`;
const profileCache = new Map<string, { at: number; facebook: SocialBrandProfile | null; instagram: SocialBrandProfile | null }>();

const httpsUrl = (value: unknown) => {
  const raw = text(value).trim();
  return /^https:\/\/\S+$/i.test(raw) && raw.length <= 1000 ? raw : null;
};
const hostOf = (value: unknown) => {
  try {
    const raw = text(value).trim();
    return raw ? new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).host.toLowerCase().replace(/^www\./, '') : '';
  } catch {
    return '';
  }
};

/** Nazwa i zdjęcie profilowe strony Facebook i profilu Instagram marki (pamięć godzinę, po błędzie — 10 minut). */
export async function brandProfiles(account: SocialMetaAccount | null, companyId: string, force = false) {
  if (!account?.connected || !account.pageToken || !account.pageId) return { facebook: null, instagram: null };
  const cached = profileCache.get(companyId);
  if (!force && cached && Date.now() - cached.at < PROFILE_TTL) return { facebook: cached.facebook, instagram: cached.instagram };
  const token = account.pageToken;
  const [page, instagram] = await Promise.all([
    metaGraph<{ name?: string; link?: string; username?: string; picture?: { data?: { url?: string; is_silhouette?: boolean } } }>(account.pageId, {
      token, label: 'Profil strony Facebook', params: { fields: 'name,link,username,picture.type(large)' }, timeoutMs: 8000,
    }).catch((error) => {
      console.warn('[social-brand] facebook profile', errorMessage(error));
      return null;
    }),
    account.instagramId
      ? metaGraph<{ username?: string; name?: string; profile_picture_url?: string }>(account.instagramId, {
        token, label: 'Profil Instagram', params: { fields: 'username,name,profile_picture_url' }, timeoutMs: 8000,
      }).catch((error) => {
        console.warn('[social-brand] instagram profile', errorMessage(error));
        return null;
      })
      : Promise.resolve(null),
  ]);
  const facebook: SocialBrandProfile | null = page ? {
    name: text(page.name) || account.pageName || 'Strona marki',
    username: text(page.username) || null,
    pictureUrl: page.picture?.data?.is_silhouette ? null : httpsUrl(page.picture?.data?.url),
    link: httpsUrl(page.link),
  } : null;
  const insta: SocialBrandProfile | null = instagram ? {
    name: text(instagram.name) || text(instagram.username) || account.instagramUsername || 'Profil marki',
    username: text(instagram.username) || account.instagramUsername || null,
    pictureUrl: httpsUrl(instagram.profile_picture_url),
    link: text(instagram.username) ? `https://www.instagram.com/${text(instagram.username)}/` : null,
  } : null;
  const failed = !page || Boolean(account.instagramId && !instagram);
  profileCache.set(companyId, { at: failed ? Date.now() - PROFILE_TTL + PROFILE_RETRY : Date.now(), facebook, instagram: insta });
  return { facebook, instagram: insta };
}

/** Dane kont marki do podglądów postów (CRM, Mac). */
export async function brandAppearance(companyId: string, account: SocialMetaAccount | null, settings: Row | null): Promise<SocialBrandAppearance> {
  const profiles = await brandProfiles(account, companyId);
  return {
    profileImageUrl: httpsUrl(settings?.profile_image_url),
    profileIconUrl: httpsUrl(settings?.profile_icon_url),
    facebook: profiles.facebook,
    instagram: profiles.instagram,
  };
}

/** Czy marka jest właścicielem strony www CRM (adres strony w „Moje firmy” = mavinci.pl). */
async function ownsSite(ctx: NativeContext, companyId: string) {
  const { data } = await ctx.supabase.from('my_companies').select('website').eq('id', companyId).maybeSingle();
  return hostOf((data as Row | null)?.website) === SITE_HOST;
}

async function siteShare(): Promise<SocialSiteShare> {
  const admin = createSupabaseAdminClient();
  const [global, home] = await Promise.all([
    admin.from('schema_org_global').select('default_image, favicon_url, updated_at').limit(1).maybeSingle(),
    admin.from('schema_org_page_metadata').select('title, description, og_image, updated_at').eq('page_slug', HOME_SLUG)
      .order('updated_at', { ascending: false }).limit(1).maybeSingle(),
  ]);
  check(global.error || home.error, 'Nie udało się odczytać ustawień strony www.');
  const g = (global.data || {}) as Row;
  const h = (home.data || {}) as Row;
  const updated = [text(g.updated_at), text(h.updated_at)].filter(Boolean).sort().pop() || null;
  return {
    url: SITE.url,
    host: SITE_HOST,
    title: text(h.title),
    description: text(h.description),
    imageUrl: httpsUrl(h.og_image) || httpsUrl(g.default_image),
    iconUrl: httpsUrl(g.favicon_url),
    defaults: { title: SITE.title, description: SITE.description, imageUrl: DEFAULT_SHARE_IMAGE, iconUrl: DEFAULT_ICON },
    updatedAt: updated,
  };
}

/** GET op=appearance&company — zdjęcie profilowe, dane kont z Meta i link do strony www (marka ze stroną). */
export async function brandSettings(ctx: NativeContext, companyIdRaw: unknown, force = false): Promise<SocialBrandSettings> {
  const companyId = uuidOrNull(companyIdRaw);
  if (!companyId) fail('Wybierz markę.');
  await requireAccess(ctx, companyId, 'view');
  const [settings, account, owner] = await Promise.all([
    ctx.supabase.from('social_settings').select('profile_image_url, profile_icon_url').eq('company_id', companyId).maybeSingle(),
    socialMetaAccount(companyId).catch(() => null),
    ownsSite(ctx, companyId),
  ]);
  if (force) profileCache.delete(companyId);
  return {
    ...(await brandAppearance(companyId, account, settings.data as Row | null)),
    site: owner ? await siteShare() : null,
    canEditSite: owner && can(ctx.employee, 'website_edit'),
    canSetFacebookPicture: Boolean(account?.connected && account.pageToken && account.pageId),
    metaConnected: Boolean(account?.connected),
  };
}

/** Kadr „cover” na środku: obraz wypełnia całe płótno (nadmiar przycięty). Także okładki poradników (`articles.server.ts`). */
export async function coverImage(bytes: Buffer, width: number, height: number, format: 'png' | 'jpeg') {
  const image = await loadImage(bytes).catch(() => null);
  if (!image || !image.width || !image.height) fail('Nie udało się odczytać obrazu. Wybierz plik JPG, PNG albo WebP.');
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  if (format === 'jpeg') {
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
  }
  const scale = Math.max(width / image.width, height / image.height);
  const drawWidth = image.width * scale;
  const drawHeight = image.height * scale;
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
  return { buffer: format === 'png' ? await canvas.encode('png') : await canvas.encode('jpeg', 88), source: { width: image.width, height: image.height } };
}

async function storeSiteImage(ctx: NativeContext, path: string, bytes: Buffer, contentType: string) {
  const { error } = await ctx.supabase.storage.from(SITE_BUCKET).upload(path, bytes, { contentType, upsert: false, cacheControl: '31536000' });
  check(error, 'Nie udało się zapisać obrazu.');
  return publicStorageUrl(SITE_BUCKET, path);
}

/**
 * POST ?op=brandImage&company&kind=profile|share — bajty obrazu (JPG / PNG / WebP, do 15 MB).
 * profile — kwadrat 1080 px (PNG, z przezroczystością) i ikona 512 px; share — miniaturka linku 1200×630 (JPG).
 * Zwraca adresy publiczne — zapis w ustawieniach dopiero przez op=brandProfile / op=siteShare.
 */
export async function brandImage(ctx: NativeContext, companyIdRaw: unknown, kindRaw: unknown, bytes: Buffer) {
  const companyId = uuidOrNull(companyIdRaw);
  if (!companyId) fail('Wybierz markę.');
  const kind = text(kindRaw);
  if (kind !== 'profile' && kind !== 'share') fail('Nieznany rodzaj obrazu.');
  if (kind === 'profile') await requireAccess(ctx, companyId, 'approve');
  else if (!(await ownsSite(ctx, companyId)) || !can(ctx.employee, 'website_edit')) fail('Nie masz uprawnień do zmiany strony www.', 403);
  if (!bytes.length) fail('Wybierz obraz.');
  if (bytes.length > BRAND_IMAGE_MAX_BYTES) fail('Obraz może mieć najwyżej 15 MB.', 413);
  if (!sniffImageType(bytes)) fail('Wybierz plik JPG, PNG albo WebP.');
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  if (kind === 'profile') {
    const large = await coverImage(bytes, 1080, 1080, 'png');
    if (Math.min(large.source.width, large.source.height) < 180) fail('Zdjęcie profilowe musi mieć co najmniej 180 × 180 px.');
    const icon = await coverImage(bytes, 512, 512, 'png');
    const [imageUrl, iconUrl] = await Promise.all([
      storeSiteImage(ctx, `brand/${companyId}/profile-${stamp}.png`, large.buffer, 'image/png'),
      storeSiteImage(ctx, `brand/${companyId}/icon-${stamp}.png`, icon.buffer, 'image/png'),
    ]);
    return { imageUrl, iconUrl };
  }
  const share = await coverImage(bytes, 1200, 630, 'jpeg');
  if (share.source.width < 600 || share.source.height < 315) fail('Miniaturka linku musi mieć co najmniej 600 × 315 px (najlepiej 1200 × 630).');
  return { imageUrl: await storeSiteImage(ctx, `brand/${companyId}/share-${stamp}.jpg`, share.buffer, 'image/jpeg') };
}

const ownBrandImage = (value: unknown, companyId: string) => {
  const url = httpsUrl(value);
  if (!url) return null;
  if (!isOwnPublicStorageUrl(url) || !url.includes(`/public/${SITE_BUCKET}/brand/${companyId}/`)) fail('Nieprawidłowy adres obrazu.');
  return url;
};

/** Facebook ponownie odczytuje link (tytuł, opis, miniaturka) — bez tego trzyma stary podgląd do 30 dni. */
async function refreshFacebookLink(companyId: string): Promise<{ status: 'refreshed' | 'skipped' | 'failed'; error: string | null }> {
  const account = await socialMetaAccount(companyId).catch(() => null);
  if (!account?.connected || !account.pageToken) return { status: 'skipped', error: null };
  try {
    await metaGraph('', { token: account.pageToken, method: 'POST', label: 'Podgląd linku na Facebooku', params: { id: `${SITE.url}/`, scrape: 'true' }, timeoutMs: 20_000 });
    return { status: 'refreshed', error: null };
  } catch (error) {
    return { status: 'failed', error: errorMessage(error) };
  }
}

async function applySiteIcon(iconUrl: string | null) {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('schema_org_global').select('id').limit(1).maybeSingle();
  check(error, 'Nie udało się odczytać ustawień strony www.');
  if (!data) fail('Brak ustawień strony www (Schema.org).');
  const result = await admin.from('schema_org_global').update({ favicon_url: iconUrl, updated_at: new Date().toISOString() }).eq('id', (data as Row).id);
  check(result.error, 'Nie udało się zapisać ikony strony.');
}

/**
 * POST op=brandProfile {companyId, imageUrl, iconUrl, applyToSite} — zdjęcie profilowe marki (akceptujący). `imageUrl: null`
 * usuwa zdjęcie. `applyToSite` (marka ze stroną, „website_edit”) — ikona strony www = ikona zdjęcia profilowego.
 */
export async function saveBrandProfile(ctx: NativeContext, body: Row) {
  const companyId = uuidOrNull(body.companyId);
  if (!companyId) fail('Wybierz markę.');
  await requireAccess(ctx, companyId, 'approve');
  const imageUrl = ownBrandImage(body.imageUrl, companyId);
  const iconUrl = imageUrl ? ownBrandImage(body.iconUrl, companyId) : null;
  if (imageUrl && !iconUrl) fail('Brak ikony zdjęcia profilowego — wgraj zdjęcie ponownie.');
  const { error } = await ctx.supabase.from('social_settings')
    .upsert({ company_id: companyId, profile_image_url: imageUrl, profile_icon_url: iconUrl }, { onConflict: 'company_id' });
  check(error, 'Nie udało się zapisać zdjęcia profilowego.');
  let linkRefresh: Awaited<ReturnType<typeof refreshFacebookLink>> | null = null;
  if (body.applyToSite === true && iconUrl) {
    if (!(await ownsSite(ctx, companyId)) || !can(ctx.employee, 'website_edit')) fail('Nie masz uprawnień do zmiany strony www.', 403);
    await applySiteIcon(iconUrl);
    linkRefresh = await refreshFacebookLink(companyId);
  }
  return { appearance: await brandSettings(ctx, companyId), linkRefresh };
}

/** POST op=facebookPicture {companyId} — zdjęcie profilowe marki jako zdjęcie strony Facebook (akceptujący). */
export async function setFacebookPicture(ctx: NativeContext, body: Row) {
  const companyId = uuidOrNull(body.companyId);
  if (!companyId) fail('Wybierz markę.');
  await requireAccess(ctx, companyId, 'approve');
  const { data } = await ctx.supabase.from('social_settings').select('profile_image_url').eq('company_id', companyId).maybeSingle();
  const imageUrl = httpsUrl((data as Row | null)?.profile_image_url);
  if (!imageUrl) fail('Najpierw zapisz zdjęcie profilowe marki.');
  const account = await socialMetaAccount(companyId);
  if (!account.connected || !account.pageToken || !account.pageId) fail('Meta nie jest połączona z marką — połącz konto w ustawieniach marketingu marki.');
  await metaGraph(`${account.pageId}/picture`, {
    token: account.pageToken, method: 'POST', label: 'Zdjęcie profilowe strony Facebook', params: { picture: imageUrl }, timeoutMs: 60_000,
  });
  profileCache.delete(companyId);
  return { appearance: await brandSettings(ctx, companyId, true) };
}

/**
 * POST op=siteShare {companyId, title, description, imageUrl, iconUrl} — link do strony www (marka ze stroną, „website_edit”):
 * tytuł i opis strony głównej, miniaturka linku (strona główna + domyślna dla podstron bez własnej) i ikona strony.
 * Pusty tytuł / opis / obraz — wartości domyślne strony. Po zapisie Facebook ponownie odczytuje link.
 */
export async function saveSiteShare(ctx: NativeContext, body: Row) {
  const companyId = uuidOrNull(body.companyId);
  if (!companyId) fail('Wybierz markę.');
  if (!(await ownsSite(ctx, companyId)) || !can(ctx.employee, 'website_edit')) fail('Nie masz uprawnień do zmiany strony www.', 403);
  const title = text(body.title).replace(/\s+/g, ' ').trim();
  const description = text(body.description).replace(/\s+/g, ' ').trim();
  if (title.length > 120) fail('Tytuł może mieć najwyżej 120 znaków (Google pokazuje około 60).');
  if (description.length > 300) fail('Opis może mieć najwyżej 300 znaków (Google pokazuje około 155).');
  const current = await siteShare();
  const share = body.imageUrl === null || text(body.imageUrl) === '' ? null : httpsUrl(body.imageUrl);
  if (body.imageUrl && !share) fail('Nieprawidłowy adres miniaturki.');
  // Nowa miniaturka — tylko wgrana tutaj (`brand/<marka>/`) albo z publicznego Storage CRM; dotychczasowa zostaje bez zmian.
  if (share && share !== current.imageUrl) {
    if (share.includes(`/public/${SITE_BUCKET}/brand/`)) ownBrandImage(share, companyId);
    else if (!isOwnPublicStorageUrl(share)) fail('Miniaturka musi pochodzić z biblioteki strony.');
  }
  const iconRaw = body.iconUrl === null || text(body.iconUrl) === '' ? null : httpsUrl(body.iconUrl);
  if (body.iconUrl && !iconRaw) fail('Nieprawidłowy adres ikony.');
  const icon = iconRaw && iconRaw !== current.iconUrl ? ownBrandImage(iconRaw, companyId) : iconRaw;
  const admin = createSupabaseAdminClient();
  const now = new Date().toISOString();
  const { data: home, error: homeError } = await admin.from('schema_org_page_metadata').select('id').eq('page_slug', HOME_SLUG)
    .order('updated_at', { ascending: false }).limit(1).maybeSingle();
  check(homeError, 'Nie udało się odczytać metadanych strony głównej.');
  const homeValues = { title: title || null, description: description || null, og_image: share, updated_at: now };
  const homeResult = home
    ? await admin.from('schema_org_page_metadata').update(homeValues).eq('id', (home as Row).id)
    : await admin.from('schema_org_page_metadata').insert({ page_slug: HOME_SLUG, ...homeValues, is_active: true });
  check(homeResult.error, 'Nie udało się zapisać tytułu i opisu strony głównej.');
  const { data: global, error: globalError } = await admin.from('schema_org_global').select('id').limit(1).maybeSingle();
  check(globalError, 'Nie udało się odczytać ustawień strony www.');
  if (!global) fail('Brak ustawień strony www (Schema.org).');
  const globalResult = await admin.from('schema_org_global').update({ default_image: share, favicon_url: icon, updated_at: now }).eq('id', (global as Row).id);
  check(globalResult.error, 'Nie udało się zapisać miniaturki i ikony strony.');
  const linkRefresh = await refreshFacebookLink(companyId);
  return { appearance: await brandSettings(ctx, companyId), linkRefresh };
}
