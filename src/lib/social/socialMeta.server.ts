import 'server-only';
import { createHmac } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { decryptMarketingCredentials } from '@/lib/marketing/crypto.server';
import { META_SOCIAL_SCOPES, MetaGraphError, hasMetaScope, metaGraph, missingMetaScopes } from '@/lib/marketing/metaGraph.server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin.server';
import { SOCIAL_BUCKET, downloadSocialFile, fail, isObject, text, type Row } from './socialCommon.server';
import { TAG_FIELDS, instagramUserTags, tagsFromRow } from './socialTags.server';
import { parseSocialLayout, socialCanvasTileCount } from './socialLayout';
import {
  LINKEDIN_TEXT_LIMIT, LinkedInUncertainError, linkedInComments, linkedInRecentPost, loadLinkedInAccount, publishLinkedInPost, replyOnLinkedIn,
  type LinkedInAccount,
} from './socialLinkedIn.server';
import {
  SOCIAL_CHANNELS, SOCIAL_CHANNEL_LABELS, channelFormat, facebookPageIdFromInput, facebookPageSlugFromInput, isSocialFormat,
  isSocialStoryChannel, socialChannelPlatform, socialPublicationText, type SocialChannel, type SocialFormat,
} from './socialShared';

/*
 * Social media ↔ Meta (Etap 2): konto marki (strona Facebook, połączony Instagram firmowy, uprawnienia z ostatniej
 * autoryzacji), publikacja zaplanowanych postów (Facebook — zdjęcie z opisem, Instagram — post i relacja), komentarze
 * (pobieranie, odpowiedź) i ostatnie posty Instagram do siatki profilu. Statystyki postów (Etap 3): `socialMetrics.server.ts`.
 * Tokeny odczytuje wyłącznie serwer (klucz serwisowy, `marketing_integrations.credentials_encrypted`) i wysyła tylko
 * w nagłówku `Authorization`. Do przeglądarki, Maca i telefonu trafia stan bez tokenów (`SocialMetaStatus`).
 * Publikacja jest odporna na przerwanie: kanał „wysyłany” (`sending`) przy następnej próbie najpierw sprawdzamy w Meta
 * (post na stronie / status kontenera Instagram) i dopiero potem wysyłamy — bez podwójnej publikacji.
 * Kanał „LinkedIn — post” (strona firmowa, `socialLinkedIn.server.ts`) korzysta z tych samych stanów publikacji
 * i komentarzy; jego gotowość jest w `channels.linkedin_page`, a stan połączenia (bez tokenu) w `linkedin`.
 */

type MetaCredentials = { user_access_token: string; page_access_tokens?: Record<string, string> };

export type SocialMetaChannelState = { ready: boolean; problem: string | null };

export type SocialMetaStatus = {
  connected: boolean;
  pageId: string | null;
  pageName: string | null;
  instagramId: string | null;
  instagramUsername: string | null;
  channels: Record<SocialChannel, SocialMetaChannelState>;
  comments: { facebookRead: boolean; facebookReply: boolean; instagram: boolean };
  /** Statystyki postów: Facebook — `read_insights` (bez niego tylko reakcje, komentarze i udostępnienia), Instagram —
   * `instagram_manage_insights` (bez niego tylko polubienia i komentarze). */
  insights: { facebook: boolean; instagram: boolean };
  missingScopes: string[];
  lastError: string | null;
  /** Strona firmowa LinkedIn marki (integracja marketingu `linkedin`) — bez tokenu. */
  linkedin: SocialLinkedInStatus;
};

export type SocialLinkedInStatus = { connected: boolean; organizationId: string | null; organizationName: string | null; comments: boolean };

export type SocialMetaAccount = SocialMetaStatus & {
  integrationId: string | null; pageToken: string | null; scopes: string[]; linkedinAccount: LinkedInAccount;
};

const ALL_SOCIAL_SCOPES = Array.from(new Set(Object.values(META_SOCIAL_SCOPES).flat()));
const REAUTHORIZE = 'kliknij „Odśwież dostęp” przy Meta w ustawieniach marketingu marki';
const instagramLookups = new Map<string, number>();

export const errorMessage = (error: unknown) =>
  (error instanceof Error && error.message ? error.message : 'Nieznany błąd.').slice(0, 1000);

/** Konto Meta marki z tokenem strony (tylko serwer). */
export async function loadMetaAccount(admin: SupabaseClient, companyId: string): Promise<SocialMetaAccount> {
  const linkedinAccount = await loadLinkedInAccount(admin, companyId).catch((error): LinkedInAccount => ({
    integrationId: null, connected: false, organizationId: null, organizationName: null, token: null, scopes: [], comments: false, reply: false,
    problem: `nie udało się sprawdzić połączenia z LinkedIn (${errorMessage(error)}).`,
  }));
  const { data } = await admin.from('marketing_integrations')
    .select('id, status, settings, scopes, credentials_encrypted, last_error')
    .eq('company_id', companyId).eq('provider', 'meta').maybeSingle();
  const row = data as Row | null;
  const settings: Row = isObject(row?.settings) ? row!.settings : {};
  const scopes = Array.isArray(row?.scopes) ? (row!.scopes as unknown[]).map(String) : [];
  const pageId = text(settings.page_id).trim() || null;
  let pageToken: string | null = null;
  let decrypted = false;
  if (row?.credentials_encrypted) {
    try {
      const credentials = decryptMarketingCredentials<MetaCredentials>(String(row.credentials_encrypted));
      pageToken = (pageId && credentials.page_access_tokens?.[pageId]) || null;
      decrypted = true;
    } catch (error) {
      console.error('[social-meta] credentials', errorMessage(error));
    }
  }
  const connected = Boolean(row && row.status !== 'not_connected' && decrypted);
  let instagramId = text(settings.instagram_account_id).trim() || null;
  let instagramUsername = text(settings.instagram_username).trim() || null;

  // Połączenie sprzed Etapu 2 nie zna konta Instagram — sprawdzamy w Meta (najwyżej raz na 10 minut) i zapisujemy.
  if (connected && row?.id && pageId && pageToken && !instagramId && hasMetaScope(scopes, 'instagram_basic')
    && Date.now() - (instagramLookups.get(String(row.id)) || 0) > 10 * 60_000) {
    instagramLookups.set(String(row.id), Date.now());
    try {
      const page = await metaGraph<{ instagram_business_account?: { id: string; username?: string } }>(pageId, {
        token: pageToken, label: 'Konto Instagram strony', params: { fields: 'instagram_business_account{id,username}' },
      });
      if (page.instagram_business_account?.id) {
        instagramId = String(page.instagram_business_account.id);
        instagramUsername = text(page.instagram_business_account.username) || null;
        await admin.from('marketing_integrations').update({
          settings: { ...settings, instagram_account_id: instagramId, instagram_username: instagramUsername || '' },
        }).eq('id', row.id);
      }
    } catch (error) {
      console.warn('[social-meta] instagram lookup', errorMessage(error));
    }
  }

  const channelProblem = (channel: SocialChannel): string | null => {
    if (channel === 'linkedin_page') return linkedinAccount.problem;
    if (!row || !row.credentials_encrypted || row.status === 'not_connected') {
      return 'Meta nie jest połączona z marką — połącz konto w ustawieniach marketingu marki.';
    }
    if (!decrypted) return `Nie udało się odczytać zapisanego dostępu do Meta — ${REAUTHORIZE}.`;
    if (!pageId) return 'Wybierz stronę Facebook w ustawieniach marketingu marki.';
    if (!pageToken) return `Brak tokenu strony Facebook — ${REAUTHORIZE}.`;
    const required = socialChannelPlatform(channel) === 'facebook' ? META_SOCIAL_SCOPES.facebookPublish : META_SOCIAL_SCOPES.instagramPublish;
    const missing = missingMetaScopes(scopes, required);
    if (missing.length) {
      return `brak uprawnień Meta: ${missing.join(', ')} — dodaj je w konfiguracji logowania aplikacji Meta i ${REAUTHORIZE}.`;
    }
    if (socialChannelPlatform(channel) === 'instagram' && !instagramId) {
      return `strona Facebook marki nie ma połączonego konta Instagram firmowego — połącz je w ustawieniach strony i ${REAUTHORIZE}.`;
    }
    return null;
  };
  const channels = Object.fromEntries(SOCIAL_CHANNELS.map((channel) => {
    const problem = channelProblem(channel);
    return [channel, { ready: !problem, problem }];
  })) as Record<SocialChannel, SocialMetaChannelState>;
  const usable = connected && Boolean(pageToken);
  return {
    integrationId: row?.id ? String(row.id) : null,
    pageToken,
    scopes,
    linkedinAccount,
    linkedin: {
      connected: linkedinAccount.connected,
      organizationId: linkedinAccount.organizationId,
      organizationName: linkedinAccount.organizationName,
      comments: Boolean(linkedinAccount.token && linkedinAccount.reply),
    },
    connected,
    pageId,
    pageName: text(settings.page_name) || null,
    instagramId,
    instagramUsername,
    channels,
    comments: {
      facebookRead: usable && hasMetaScope(scopes, 'pages_read_user_content'),
      facebookReply: usable && hasMetaScope(scopes, 'pages_read_user_content') && hasMetaScope(scopes, 'pages_manage_engagement'),
      instagram: usable && Boolean(instagramId) && hasMetaScope(scopes, 'instagram_manage_comments'),
    },
    insights: {
      facebook: usable && hasMetaScope(scopes, 'read_insights'),
      instagram: usable && Boolean(instagramId) && hasMetaScope(scopes, 'instagram_manage_insights'),
    },
    missingScopes: connected ? missingMetaScopes(scopes, ALL_SOCIAL_SCOPES) : [],
    lastError: text(row?.last_error) || null,
  };
}

/** Stan konta Meta bez tokenów — dla web, Maca i telefonu. */
export function metaStatusDTO(account: SocialMetaAccount): SocialMetaStatus {
  return {
    connected: account.connected,
    pageId: account.pageId,
    pageName: account.pageName,
    instagramId: account.instagramId,
    instagramUsername: account.instagramUsername,
    channels: account.channels,
    comments: account.comments,
    insights: account.insights,
    missingScopes: account.missingScopes,
    lastError: account.lastError,
    linkedin: account.linkedin,
  };
}

export async function socialMetaAccount(companyId: string) {
  return loadMetaAccount(createSupabaseAdminClient(), companyId);
}

// Siatka profilu: ostatnie posty Instagram ----------------------------------------------------------------------------

export type InstagramGridItem = { id: string; imageUrl: string | null; permalink: string | null; date: string | null };
const gridCache = new Map<string, { at: number; items: InstagramGridItem[] }>();

/** Ostatnie posty profilu Instagram marki (pamięć 5 minut); `null` — konto nie jest dostępne. */
export async function instagramRecentMedia(account: SocialMetaAccount, companyId: string): Promise<InstagramGridItem[] | null> {
  if (!account.connected || !account.pageToken || !account.instagramId || !hasMetaScope(account.scopes, 'instagram_basic')) return null;
  const cached = gridCache.get(companyId);
  if (cached && Date.now() - cached.at < 5 * 60_000) return cached.items;
  try {
    const result = await metaGraph<{ data?: Row[] }>(`${account.instagramId}/media`, {
      token: account.pageToken,
      label: 'Posty Instagram',
      params: { fields: 'id,media_type,media_url,thumbnail_url,permalink,timestamp', limit: 12 },
      timeoutMs: 15_000,
    });
    const items = (result.data || []).map((item) => ({
      id: text(item.id),
      imageUrl: (item.media_type === 'VIDEO' ? text(item.thumbnail_url) : text(item.media_url)) || null,
      permalink: text(item.permalink) || null,
      date: text(item.timestamp) || null,
    }));
    gridCache.set(companyId, { at: Date.now(), items });
    return items;
  } catch (error) {
    console.warn('[social-meta] instagram grid', errorMessage(error));
    return null;
  }
}

// Publikacja -----------------------------------------------------------------------------------------------------------

const MAX_ATTEMPTS = 5;
/** Instagram: opis razem z hashtagami. */
export const INSTAGRAM_CAPTION_LIMIT = 2200;
const CHANNEL_ORDER: SocialChannel[] = ['instagram_feed', 'facebook_feed', 'linkedin_page', 'instagram_story', 'facebook_story'];
/** Najwięcej klatek relacji (okładka i kolejne zdjęcia) — `social_publications.tile` 1…10. */
const STORY_FRAMES = 10;

export type SocialPublishResult = { postId: string; status: string; error: string | null };

type PublicationRow = {
  id: string; status: string; attempts: number; attempted_at: string | null; container_id: string | null;
};

/** Błąd, po którym nie wiadomo, czy Meta przyjęła publikację (przerwane połączenie) — kanał zostaje „wysyłany”. */
class UncertainPublishError extends Error {}
/** Kanał nie został wysłany (brak grafiki, konto Meta niegotowe) — stan publikacji kanału się nie zmienia. */
class PrecheckError extends Error {}

const uncertain = (error: unknown) =>
  (error instanceof MetaGraphError && error.status === 0) || error instanceof LinkedInUncertainError
    ? new UncertainPublishError(`${(error as Error).message} Sprawdzę przy następnej próbie, czy post już jest, zanim wyślę go ponownie.`)
    : error;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Stan publikacji kanału (siatka profilu — osobny wiersz na kafelek, `tile` 1…n; zwykły post — `tile` 0). */
async function publicationRow(admin: SupabaseClient, post: Row, channel: SocialChannel, format: SocialFormat, tile = 0): Promise<PublicationRow> {
  const { data: existing, error } = await admin.from('social_publications').select('id, status, attempts, attempted_at, container_id')
    .eq('post_id', post.id).eq('channel', channel).eq('tile', tile).maybeSingle();
  if (error) throw new Error(`Nie udało się odczytać stanu publikacji: ${error.message}`);
  if (existing) return existing as PublicationRow;
  const { data, error: insertError } = await admin.from('social_publications')
    .insert({ post_id: post.id, company_id: post.company_id, channel, tile, format, status: 'pending' })
    .select('id, status, attempts, attempted_at, container_id').single();
  if (insertError || !data) throw new Error(`Nie udało się zapisać stanu publikacji: ${insertError?.message || ''}`);
  return data as PublicationRow;
}

async function updatePublication(admin: SupabaseClient, id: string, values: Row) {
  const { error } = await admin.from('social_publications').update(values).eq('id', id);
  if (error) throw new Error(`Nie udało się zapisać stanu publikacji: ${error.message}`);
}

async function signedImageUrl(admin: SupabaseClient, path: string) {
  const { data, error } = await admin.storage.from(SOCIAL_BUCKET).createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) throw new Error('nie udało się udostępnić grafiki dla Meta.');
  return data.signedUrl;
}

const httpsOrNull = (value: unknown) => {
  const url = text(value).trim();
  return /^https:\/\/\S{4,}$/.test(url) && url.length <= 2000 ? url : null;
};

async function facebookPermalink(token: string, postId: string) {
  try {
    const result = await metaGraph<{ permalink_url?: string }>(postId, { token, label: 'Link do posta Facebook', params: { fields: 'permalink_url' } });
    return httpsOrNull(result.permalink_url) || `https://www.facebook.com/${postId}`;
  } catch {
    return `https://www.facebook.com/${postId}`;
  }
}

/** Link do relacji strony (lista relacji Facebook Stories API); null — Meta go nie podała. */
async function facebookStoryPermalink(token: string, pageId: string, postId: string) {
  try {
    const stories = await metaGraph<{ data?: Row[] }>(`${pageId}/stories`, { token, label: 'Link do relacji Facebook', params: { limit: 10 } });
    const found = (stories.data || []).find((item) => text(item.post_id) === postId);
    return found ? httpsOrNull(found.url) : null;
  } catch {
    return null;
  }
}

async function instagramPermalink(token: string, mediaId: string) {
  try {
    const result = await metaGraph<{ permalink?: string }>(mediaId, { token, label: 'Link do posta Instagram', params: { fields: 'permalink' } });
    return httpsOrNull(result.permalink);
  } catch {
    return null;
  }
}

const sameText = (a: unknown, b: string) => text(a).replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();
/** Czas relacji strony z Facebook Stories API (sekundy od 1970 albo data ISO) jako data ISO; '' — brak. */
const storyTime = (value: unknown) => {
  const raw = text(value).trim();
  if (!raw) return '';
  const date = /^[0-9]{9,11}$/.test(raw) ? new Date(Number(raw) * 1000) : new Date(raw);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
};
const notBefore = (value: unknown, since: number) => {
  const time = new Date(text(value)).getTime();
  return Number.isFinite(time) && time >= since;
};

/** Kontener Instagram gotowy do publikacji (zdjęcia zwykle od razu; czekamy najwyżej ~20 s). */
/** Kontener Instagram gotowy do publikacji; wideo (u506) Instagram przetwarza dłużej — do ok. 3 minut. */
async function waitForContainer(token: string, containerId: string, video = false) {
  for (let attempt = 0; attempt < (video ? 60 : 8); attempt += 1) {
    const result = await metaGraph<{ status_code?: string; status?: string }>(containerId, {
      token, label: 'Instagram', params: { fields: 'status_code,status' },
    });
    const status = text(result.status_code);
    if (status === 'FINISHED') return;
    if (status === 'ERROR' || status === 'EXPIRED') {
      throw new Error(`Instagram odrzucił ${video ? 'wideo' : 'grafikę'}${result.status ? ` (${result.status})` : ''}.`);
    }
    await sleep(video ? 3000 : 2500);
  }
  throw new Error(`Instagram jeszcze przetwarza ${video ? 'wideo' : 'grafikę'} — ponów publikację za chwilę.`);
}

/**
 * Wysyłka filmu relacji strony do Facebooka (`rupload`): najpierw adres pliku (`file_url` — Facebook pobiera film sam), gdy
 * się nie uda — plik z serwera CRM (`offset` 0, `file_size`).
 */
async function uploadFacebookVideo(admin: SupabaseClient, token: string, uploadUrl: string, path: string, fileUrl: string) {
  const send = async (headers: Record<string, string>, body?: Buffer) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 180_000);
    try {
      const response = await fetch(uploadUrl, {
        method: 'POST', headers: { Authorization: `OAuth ${token}`, ...headers }, body: body ? new Uint8Array(body) : undefined,
        cache: 'no-store', signal: controller.signal,
      });
      const payload = await response.json().catch(() => ({})) as Row;
      const problem = isObject(payload.error) ? text((payload.error as Row).message) : '';
      return { ok: response.ok && (payload.success === true || payload.success === 'true'), problem };
    } catch (error) {
      return { ok: false, problem: errorMessage(error) };
    } finally {
      clearTimeout(timer);
    }
  };
  const byUrl = await send({ file_url: fileUrl });
  if (byUrl.ok) return;
  const bytes = await downloadSocialFile(admin, path);
  const byFile = await send({ offset: '0', file_size: String(bytes.length) }, bytes);
  if (!byFile.ok) throw new Error(`Facebook nie przyjął wideo relacji${byFile.problem || byUrl.problem ? ` (${byFile.problem || byUrl.problem})` : ''}.`);
}

/**
 * Kanał przerwany w trakcie wysyłki: czy post już jest w Meta? `done` — oznaczono jako opublikowany;
 * `container` — kontener Instagram gotowy do ponownej publikacji; `null` — można wysłać od nowa.
 */
async function recoverPublication(
  admin: SupabaseClient, account: SocialMetaAccount, channel: SocialChannel, publication: PublicationRow, message: string,
  /** Identyfikatory postów Instagram już przypisane innym kafelkom tej siatki (ten sam opis — nie mylić kafelków). */
  exclude: string[] = [],
): Promise<'done' | { container: string } | null> {
  const token = account.pageToken as string;
  const since = (publication.attempted_at ? new Date(publication.attempted_at).getTime() : Date.now()) - 5 * 60_000;
  try {
    if (channel === 'facebook_feed') {
      const posts = await metaGraph<{ data?: Row[] }>(`${account.pageId}/published_posts`, {
        token, label: 'Facebook', params: { fields: 'id,message,created_time,permalink_url', limit: 10 },
      });
      const found = (posts.data || []).find((item) => sameText(item.message, message) && notBefore(item.created_time, since));
      if (!found) return null;
      await updatePublication(admin, publication.id, {
        status: 'published', external_id: text(found.id), permalink: httpsOrNull(found.permalink_url) || `https://www.facebook.com/${text(found.id)}`,
        published_at: text(found.created_time) || new Date().toISOString(), error: null,
      });
      return 'done';
    }
    if (channel === 'facebook_story') {
      // Relacja strony: ostatnie relacje utworzone po rozpoczęciu wysyłki (pomijając klatki już przypisane innym wierszom).
      const stories = await metaGraph<{ data?: Row[] }>(`${account.pageId}/stories`, {
        token, label: 'Facebook — relacja', params: { limit: 10 },
      });
      const found = (stories.data || []).find((item) => notBefore(storyTime(item.creation_time), since)
        && !exclude.includes(text(item.post_id)));
      if (!found) return null;
      await updatePublication(admin, publication.id, {
        status: 'published', external_id: text(found.post_id) || null, permalink: httpsOrNull(found.url),
        published_at: storyTime(found.creation_time) || new Date().toISOString(), error: null,
      });
      return 'done';
    }
    if (!publication.container_id) return null;
    const container = await metaGraph<{ status_code?: string }>(publication.container_id, {
      token, label: 'Instagram', params: { fields: 'status_code' },
    });
    const status = text(container.status_code);
    if (status === 'FINISHED' || status === 'IN_PROGRESS') return { container: publication.container_id };
    if (status !== 'PUBLISHED') return null;
    const path = channel === 'instagram_story' ? `${account.instagramId}/stories` : `${account.instagramId}/media`;
    const media = await metaGraph<{ data?: Row[] }>(path, {
      token, label: 'Instagram', params: { fields: 'id,caption,timestamp,permalink', limit: 10 },
    });
    const found = (media.data || []).find((item) => notBefore(item.timestamp, since) && !exclude.includes(text(item.id))
      && (channel === 'instagram_story' || sameText(item.caption, message)));
    await updatePublication(admin, publication.id, {
      status: 'published', external_id: found ? text(found.id) : null, permalink: found ? httpsOrNull(found.permalink) : null,
      published_at: found ? text(found.timestamp) || new Date().toISOString() : new Date().toISOString(), error: null,
    });
    return 'done';
  } catch (error) {
    // Nie da się sprawdzić — nie ponawiamy na ślepo; przy kolejnej próbie użytkownik świadomie wyśle ponownie.
    await updatePublication(admin, publication.id, {
      status: 'failed',
      error: `Nie udało się sprawdzić, czy post już jest w Meta (${errorMessage(error)}). Sprawdź profil przed ponowieniem publikacji.`.slice(0, 2000),
    });
    throw new Error('nie udało się sprawdzić, czy post już jest w Meta — sprawdź profil przed ponowieniem publikacji.');
  }
}

/**
 * Publikacja kanału. `paths` — grafika okładki i (feed Instagram, Facebook) kolejne zdjęcia karuzeli w tym samym formacie:
 * Instagram — karuzela (kontenery zdjęć `is_carousel_item` + kontener `CAROUSEL`), Facebook — jeden post z kilkoma zdjęciami
 * (zdjęcia bez publikacji + post `/feed` z `attached_media`). Relacja — jedna klatka na wywołanie (`tile` — numer klatki):
 * Instagram — kontener `STORIES`, Facebook — zdjęcie bez publikacji i `photo_stories` (u505).
 */
async function publishChannel(
  admin: SupabaseClient, account: SocialMetaAccount, post: Row, channel: SocialChannel, format: SocialFormat, paths: string[], message: string,
  /** Kafelek siatki profilu (osobny post Instagram) i posty już opublikowane z innych kafelków. */
  tile = 0, exclude: string[] = [],
  /** Klatka relacji z wideo (u506): `paths[0]` — plik filmu w bibliotece. */
  video = false,
) {
  if (video && !isSocialStoryChannel(channel)) throw new PrecheckError('wideo trafia tylko do relacji.');
  const publication = await publicationRow(admin, post, channel, format, tile);
  if (publication.status === 'published') return;
  const token = account.pageToken as string;
  let reusable: string | null = null;
  if (publication.status === 'sending') {
    const recovered = await recoverPublication(admin, account, channel, publication, message, exclude);
    if (recovered === 'done') return;
    reusable = recovered?.container || null;
  }
  await updatePublication(admin, publication.id, {
    status: 'sending', attempts: (Number(publication.attempts) || 0) + 1, attempted_at: new Date().toISOString(), error: null, format,
    account_id: socialChannelPlatform(channel) === 'facebook' ? account.pageId : account.instagramId,
  });
  const imageUrls: string[] = [];
  for (const path of isSocialStoryChannel(channel) ? paths.slice(0, 1) : paths.slice(0, 10)) imageUrls.push(await signedImageUrl(admin, path));
  const imageUrl = imageUrls[0];
  // Oznaczenia (u338): lokalizacja i współtwórcy — post i karuzela (siatka profilu: tylko kafelek 1 z opisem); konta na
  // zdjęciach — według numeru zdjęcia (siatka: numer kafelka); relacja — konta bez miejsca na zdjęciu (bez naklejki).
  // Instagram nie przyjął oznaczeń (np. konto prywatne) — kontener bez nich, a publikacja dostaje informację w `error`.
  const tags = tagsFromRow(post);
  const placeId = tile <= 1 ? tags.location?.pageId || null : null;
  const collaborators = tile <= 1 && tags.collaborators.length ? JSON.stringify(tags.collaborators) : null;
  const photoTags = (photo: number) => tagsJson(instagramUserTags(tags.userTags.filter((tag) => tag.photo === photo).map((tag) => tag.username)));
  let taggingProblem: string | null = null;
  const createMedia = async (params: Record<string, string | boolean | null>, label: string) => {
    try {
      return await metaGraph<{ id?: string }>(`${account.instagramId}/media`, { token, method: 'POST', label, params, timeoutMs: 90_000 });
    } catch (error) {
      if (!TAG_PARAMS.some((key) => params[key] != null) || (error instanceof MetaGraphError && error.transient)) throw error;
      taggingProblem = taggingProblem || errorMessage(error);
      const plain = Object.fromEntries(Object.entries(params).filter(([key]) => !TAG_PARAMS.includes(key)));
      return metaGraph<{ id?: string }>(`${account.instagramId}/media`, { token, method: 'POST', label, params: plain, timeoutMs: 90_000 });
    }
  };
  const taggingNote = () => (taggingProblem ? `Opublikowano bez oznaczeń — ${taggingProblem}`.slice(0, 1000) : null);

  if (channel === 'facebook_story' && video) {
    // Relacja strony z wideo: wysyłka filmu (start → plik → koniec); niepewny wynik — tylko przy zakończeniu (tworzy relację).
    const start = await metaGraph<{ video_id?: string; upload_url?: string }>(`${account.pageId}/video_stories`, {
      token, method: 'POST', label: 'Facebook — relacja', params: { upload_phase: 'start' }, timeoutMs: 60_000,
    });
    const videoId = text(start.video_id);
    const uploadUrl = httpsOrNull(start.upload_url);
    if (!videoId || !uploadUrl) throw new Error('Facebook nie przygotował wysyłki wideo relacji.');
    await uploadFacebookVideo(admin, token, uploadUrl, paths[0], imageUrl);
    let story: { post_id?: string };
    try {
      story = await metaGraph(`${account.pageId}/video_stories`, {
        token, method: 'POST', label: 'Facebook — relacja', params: { upload_phase: 'finish', video_id: videoId }, timeoutMs: 120_000,
      });
    } catch (error) {
      throw uncertain(error);
    }
    const externalId = text(story.post_id);
    await updatePublication(admin, publication.id, {
      status: 'published', external_id: externalId || null,
      permalink: externalId ? await facebookStoryPermalink(token, account.pageId as string, externalId) : null,
      published_at: new Date().toISOString(), error: null,
    });
    return;
  }

  if (channel === 'facebook_story') {
    // Relacja strony: zdjęcie bez publikacji, potem relacja z nim (niepewny wynik — tylko przy samej relacji).
    const photo = await metaGraph<{ id?: string }>(`${account.pageId}/photos`, {
      token, method: 'POST', label: 'Facebook — relacja', params: { url: imageUrl, published: false }, timeoutMs: 90_000,
    });
    const photoId = text(photo.id);
    if (!photoId) throw new Error('Facebook nie przyjął zdjęcia relacji.');
    let story: { post_id?: string };
    try {
      story = await metaGraph(`${account.pageId}/photo_stories`, {
        token, method: 'POST', label: 'Facebook — relacja', params: { photo_id: photoId }, timeoutMs: 90_000,
      });
    } catch (error) {
      throw uncertain(error);
    }
    const externalId = text(story.post_id);
    await updatePublication(admin, publication.id, {
      status: 'published', external_id: externalId || null,
      permalink: externalId ? await facebookStoryPermalink(token, account.pageId as string, externalId) : null,
      published_at: new Date().toISOString(), error: null,
    });
    return;
  }

  if (channel === 'facebook_feed' && imageUrls.length > 1) {
    // Kilka zdjęć: najpierw zdjęcia bez publikacji, potem jeden post z nimi (niepewny wynik — tylko przy samym poście).
    const mediaIds: string[] = [];
    for (const url of imageUrls) {
      const photo = await metaGraph<{ id?: string }>(`${account.pageId}/photos`, {
        token, method: 'POST', label: 'Facebook', params: { url, published: false }, timeoutMs: 90_000,
      });
      if (!text(photo.id)) throw new Error('Facebook nie przyjął zdjęcia karuzeli.');
      mediaIds.push(text(photo.id));
    }
    const params: Record<string, string> = { message };
    mediaIds.forEach((id, index) => { params[`attached_media[${index}]`] = JSON.stringify({ media_fbid: id }); });
    if (placeId) params.place = placeId;
    let created: { id?: string };
    try {
      created = await metaGraph(`${account.pageId}/feed`, { token, method: 'POST', label: 'Facebook', params, timeoutMs: 90_000 });
    } catch (error) {
      // Nieprawidłowa lokalizacja (kod 100) — Facebook odrzuca żądanie bez tworzenia posta: ponawiamy bez niej.
      if (!placeId || !(error instanceof MetaGraphError) || error.code !== 100) throw uncertain(error);
      taggingProblem = errorMessage(error);
      delete params.place;
      try {
        created = await metaGraph(`${account.pageId}/feed`, { token, method: 'POST', label: 'Facebook', params, timeoutMs: 90_000 });
      } catch (retryError) {
        throw uncertain(retryError);
      }
    }
    const externalId = text(created.id);
    if (!externalId) throw new Error('Facebook nie zwrócił identyfikatora posta.');
    await updatePublication(admin, publication.id, {
      status: 'published', external_id: externalId, permalink: await facebookPermalink(token, externalId),
      published_at: new Date().toISOString(), error: taggingNote(),
    });
    return;
  }

  if (channel === 'facebook_feed') {
    let result: { id?: string; post_id?: string };
    const params: Record<string, string | boolean> = { url: imageUrl, caption: message, published: true };
    if (placeId) params.place = placeId;
    try {
      result = await metaGraph(`${account.pageId}/photos`, { token, method: 'POST', label: 'Facebook', params, timeoutMs: 90_000 });
    } catch (error) {
      if (!placeId || !(error instanceof MetaGraphError) || error.code !== 100) throw uncertain(error);
      taggingProblem = errorMessage(error);
      delete params.place;
      try {
        result = await metaGraph(`${account.pageId}/photos`, { token, method: 'POST', label: 'Facebook', params, timeoutMs: 90_000 });
      } catch (retryError) {
        throw uncertain(retryError);
      }
    }
    const externalId = text(result.post_id) || `${account.pageId}_${text(result.id)}`;
    await updatePublication(admin, publication.id, {
      status: 'published', external_id: externalId, permalink: await facebookPermalink(token, externalId),
      published_at: new Date().toISOString(), error: taggingNote(),
    });
    return;
  }

  let container = reusable;
  if (!container && channel === 'instagram_feed' && imageUrls.length > 1) {
    // Karuzela: kontener każdego zdjęcia, potem kontener karuzeli z opisem (jego identyfikator — do wznowienia publikacji).
    const children: string[] = [];
    for (const [index, url] of imageUrls.entries()) {
      const child = await createMedia({ image_url: url, is_carousel_item: true, user_tags: photoTags(index + 1) }, 'Instagram');
      if (!text(child.id)) throw new Error('Instagram nie przyjął zdjęcia karuzeli.');
      children.push(text(child.id));
    }
    for (const child of children) await waitForContainer(token, child);
    const created = await createMedia({
      media_type: 'CAROUSEL', children: children.join(','), caption: message, location_id: placeId, collaborators,
    }, 'Instagram');
    container = text(created.id);
    if (!container) throw new Error('Instagram nie zwrócił identyfikatora karuzeli.');
    await updatePublication(admin, publication.id, { container_id: container });
  }
  if (!container) {
    // Kafelek siatki bez hashtagów — bez opisu.
    // Relacja z kilku klatek: oznaczenia kont tylko na pierwszej (jedno powiadomienie dla oznaczonych).
    const created = await createMedia(channel === 'instagram_story'
      ? {
        ...(video ? { video_url: imageUrl } : { image_url: imageUrl }), media_type: 'STORIES',
        user_tags: tile <= 1 ? tagsJson(tags.storyTags.map((username) => ({ username }))) : null,
      }
      : { image_url: imageUrl, ...(message ? { caption: message } : {}), user_tags: photoTags(tile || 1), location_id: placeId, collaborators },
    'Instagram');
    container = text(created.id);
    if (!container) throw new Error('Instagram nie zwrócił identyfikatora kontenera.');
    await updatePublication(admin, publication.id, { container_id: container });
  }
  await waitForContainer(token, container, video);
  let media: { id?: string };
  try {
    media = await metaGraph(`${account.instagramId}/media_publish`, {
      token, method: 'POST', label: 'Instagram', params: { creation_id: container }, timeoutMs: 90_000,
    });
  } catch (error) {
    throw uncertain(error);
  }
  const mediaId = text(media.id);
  await updatePublication(admin, publication.id, {
    status: 'published', external_id: mediaId || null, permalink: mediaId ? await instagramPermalink(token, mediaId) : null,
    published_at: new Date().toISOString(), error: taggingNote(),
  });
}

/**
 * Publikacja na stronie firmowej LinkedIn: zdjęcia (okładka i karuzela w tym samym formacie) wysłane z serwera CRM, potem
 * jeden post z opisem. Kanał przerwany w trakcie wysyłki — najpierw sprawdzamy ostatnie posty strony (ten sam opis, czas
 * próby), dopiero potem wysyłamy ponownie.
 */
async function publishLinkedInChannel(
  admin: SupabaseClient, account: LinkedInAccount, post: Row, format: SocialFormat, paths: string[], message: string,
) {
  const publication = await publicationRow(admin, post, 'linkedin_page', format);
  if (publication.status === 'published') return;
  if (publication.status === 'sending') {
    const since = (publication.attempted_at ? new Date(publication.attempted_at).getTime() : Date.now()) - 5 * 60_000;
    let found: { id: string; permalink: string } | null;
    try {
      found = await linkedInRecentPost(account, message, since);
    } catch (error) {
      await updatePublication(admin, publication.id, {
        status: 'failed',
        error: `Nie udało się sprawdzić, czy post już jest na LinkedIn (${errorMessage(error)}). Sprawdź stronę przed ponowieniem publikacji.`.slice(0, 2000),
      });
      throw new Error('nie udało się sprawdzić, czy post już jest na LinkedIn — sprawdź stronę przed ponowieniem publikacji.');
    }
    if (found) {
      await updatePublication(admin, publication.id, {
        status: 'published', external_id: found.id, permalink: found.permalink, published_at: new Date().toISOString(), error: null,
      });
      return;
    }
  }
  await updatePublication(admin, publication.id, {
    status: 'sending', attempts: (Number(publication.attempts) || 0) + 1, attempted_at: new Date().toISOString(), error: null, format,
    account_id: account.organizationId,
  });
  const files: Buffer[] = [];
  for (const path of paths.slice(0, 10)) files.push(await downloadSocialFile(admin, path));
  let created: { id: string; permalink: string };
  try {
    created = await publishLinkedInPost(account, files, message);
  } catch (error) {
    throw uncertain(error);
  }
  await updatePublication(admin, publication.id, {
    status: 'published', external_id: created.id, permalink: created.permalink, published_at: new Date().toISOString(), error: null,
  });
}

async function publishClaimedPost(admin: SupabaseClient, postId: string, actorId: string | null): Promise<SocialPublishResult> {
  const errors: string[] = [];
  try {
    const { data } = await admin.from('social_posts').select(`id, company_id, channels, caption, hashtags, publish_attempts, ${TAG_FIELDS}`)
      .eq('id', postId).maybeSingle();
    const post = data as Row | null;
    if (!post) throw new Error('Nie znaleziono posta.');
    if (Number(post.publish_attempts) > MAX_ATTEMPTS) {
      throw new Error('Publikacja nie powiodła się po kilku próbach — sprawdź połączenie kont marki (Meta, LinkedIn) i ponów publikację.');
    }
    const { data: problems } = await admin.rpc('social_post_problems', { p_post_id: postId, p_require_consent: true });
    if (Array.isArray(problems) && problems.length) throw new Error((problems as unknown[]).map(text).join(' '));
    const account = await loadMetaAccount(admin, String(post.company_id));
    const [{ data: variantData }, { data: slideData }, { data: tileData }] = await Promise.all([
      admin.from('social_post_variants').select('format, rendered_path, render_hash, asset_id, layout, asset:social_assets(kind, storage_path)').eq('post_id', postId),
      admin.from('social_post_slides').select('format, position, rendered_path, asset:social_assets(kind, storage_path)').eq('post_id', postId).order('position'),
      admin.from('social_post_tiles').select('position, rendered_path, render_hash').eq('post_id', postId).order('position'),
    ]);
    // Wideo (u506): plik filmu zamiast grafiki — tylko w relacjach (pozostałe kanały — błąd przed wysyłką).
    const videoPath = (row: Row) => (isObject(row.asset) && row.asset.kind === 'video' && text(row.asset.storage_path) ? text(row.asset.storage_path) : null);
    const rendered = new Map<SocialFormat, string>();
    const videos = new Set<string>();
    for (const variant of (variantData || []) as Row[]) {
      if (!variant.asset_id || !isSocialFormat(variant.format)) continue;
      const movie = videoPath(variant);
      if (movie) {
        rendered.set(variant.format, movie);
        videos.add(movie);
      } else if (variant.rendered_path) {
        rendered.set(variant.format, String(variant.rendered_path));
      }
    }
    const slides = (slideData || []) as Row[];
    const channels = CHANNEL_ORDER.filter((channel) => Array.isArray(post.channels) && post.channels.includes(channel));
    const hashtags = Array.isArray(post.hashtags) ? (post.hashtags as unknown[]).map(text) : [];
    const message = socialPublicationText(text(post.caption), hashtags);
    // Siatka profilu / panorama: kafelki z jednego, aktualnego renderu dużej grafiki (wariant 4:5).
    const canvasVariant = ((variantData || []) as Row[]).find((variant) => variant.format === '4:5' && parseSocialLayout(variant.layout)?.canvas);
    const canvas = canvasVariant ? parseSocialLayout(canvasVariant.layout)?.canvas || null : null;
    if (canvas) {
      const tiles = ((tileData || []) as Row[]).filter((tile) => Number(tile.position) <= socialCanvasTileCount(canvas));
      const ready = Boolean(canvasVariant?.asset_id) && tiles.length === socialCanvasTileCount(canvas)
        && tiles.every((tile) => tile.rendered_path && tile.render_hash === canvasVariant?.render_hash);
      for (const channel of channels) {
        let tile = 0;
        try {
          const problem = account.channels[channel].problem;
          if (problem) throw new PrecheckError(problem);
          if (!ready) throw new PrecheckError('brak aktualnych kafelków — zapisz post, żeby je wygenerować.');
          if (canvas.mode === 'grid') {
            if (channel !== 'instagram_feed') throw new PrecheckError('siatkę profilu publikujemy tylko na Instagramie.');
            if (message.length > INSTAGRAM_CAPTION_LIMIT) {
              throw new PrecheckError(`opis z hashtagami ma ${message.length} znaków — Instagram przyjmuje najwyżej ${INSTAGRAM_CAPTION_LIMIT}.`);
            }
            // Od ostatniego kafelka do pierwszego — w profilu najnowszy (kafelek 1) jest w lewym górnym rogu. Opis z hashtagami
            // przy kafelku 1, przy pozostałych same hashtagi. Błąd kafelka zatrzymuje kolejne (siatka bez przesunięć).
            const tagsOnly = hashtags.length ? socialPublicationText('', hashtags) : '';
            for (const item of [...tiles].reverse()) {
              tile = Number(item.position);
              const { data: done } = await admin.from('social_publications').select('external_id')
                .eq('post_id', postId).eq('channel', channel).eq('status', 'published').gt('tile', 0);
              const exclude = ((done || []) as Row[]).map((row) => text(row.external_id)).filter(Boolean);
              await publishChannel(admin, account, post, channel, '4:5', [String(item.rendered_path)], tile === 1 ? message : tagsOnly, tile, exclude);
              if (tile > 1) await sleep(2500);
            }
            continue;
          }
          if (isSocialStoryChannel(channel)) throw new PrecheckError('panorama nie trafia do relacji — usuń ten kanał.');
          if (channel === 'instagram_feed' && message.length > INSTAGRAM_CAPTION_LIMIT) {
            throw new PrecheckError(`opis z hashtagami ma ${message.length} znaków — Instagram przyjmuje najwyżej ${INSTAGRAM_CAPTION_LIMIT}.`);
          }
          if (channel === 'linkedin_page' && message.length > LINKEDIN_TEXT_LIMIT) {
            throw new PrecheckError(`opis z hashtagami ma ${message.length} znaków — LinkedIn przyjmuje najwyżej ${LINKEDIN_TEXT_LIMIT}.`);
          }
          const paths = tiles.map((item) => String(item.rendered_path));
          if (channel === 'linkedin_page') await publishLinkedInChannel(admin, account.linkedinAccount, post, '4:5', paths, message);
          else await publishChannel(admin, account, post, channel, '4:5', paths, message);
        } catch (error) {
          const failure = `${SOCIAL_CHANNEL_LABELS[channel]}${tile ? ` (kafelek ${tile})` : ''}: ${errorMessage(error)}`.slice(0, 2000);
          errors.push(failure);
          const { data: publication } = await admin.from('social_publications').select('id, status')
            .eq('post_id', postId).eq('channel', channel).eq('tile', tile).maybeSingle();
          if (publication && publication.status !== 'published') {
            const keep = error instanceof UncertainPublishError || error instanceof PrecheckError;
            await admin.from('social_publications').update(keep ? { error: failure } : { status: 'failed', error: failure }).eq('id', publication.id);
          }
        }
      }
    }
    for (const channel of canvas ? [] : channels) {
      let tile = 0;
      try {
        const format = channelFormat(channel, Array.from(rendered.keys()));
        if (!format) throw new PrecheckError('brak wygenerowanej grafiki — zapisz post, żeby ją utworzyć.');
        const problem = account.channels[channel].problem;
        if (problem) throw new PrecheckError(problem);
        if (channel === 'instagram_feed' && message.length > INSTAGRAM_CAPTION_LIMIT) {
          throw new PrecheckError(`opis z hashtagami ma ${message.length} znaków — Instagram przyjmuje najwyżej ${INSTAGRAM_CAPTION_LIMIT}.`);
        }
        if (channel === 'linkedin_page' && message.length > LINKEDIN_TEXT_LIMIT) {
          throw new PrecheckError(`opis z hashtagami ma ${message.length} znaków — LinkedIn przyjmuje najwyżej ${LINKEDIN_TEXT_LIMIT}.`);
        }
        // Karuzela (feed) i klatki relacji: kolejne zdjęcia w formacie okładki kanału — bez grafiki któregoś zdjęcia nie
        // wysyłamy niepełnej karuzeli ani relacji.
        const extra = slides.filter((slide) => slide.format === format);
        const positions = new Set(slides.map((slide) => Number(slide.position)));
        if (extra.length < positions.size || extra.some((slide) => !slide.rendered_path && !videoPath(slide))) {
          throw new PrecheckError(isSocialStoryChannel(channel)
            ? 'brak grafik klatek relacji — zapisz post, żeby je utworzyć.' : 'brak grafik karuzeli — zapisz post, żeby je utworzyć.');
        }
        for (const slide of extra) if (videoPath(slide)) videos.add(videoPath(slide) as string);
        const paths = [rendered.get(format) as string, ...extra.map((slide) => videoPath(slide) || String(slide.rendered_path))];
        if (!isSocialStoryChannel(channel) && paths.some((path) => videos.has(path))) {
          throw new PrecheckError('wideo trafia tylko do relacji — usuń ten kanał albo wybierz zdjęcie.');
        }
        if (channel === 'linkedin_page') {
          await publishLinkedInChannel(admin, account.linkedinAccount, post, format, paths, message);
        } else if (isSocialStoryChannel(channel)) {
          // Relacja: każda klatka osobno, w kolejności (klatka 1 — okładka); błąd klatki zatrzymuje kolejne (bez zmiany
          // kolejności). Jedna klatka — `tile` 0 (jak dotąd), kilka — `tile` 1…n.
          const frames = paths.slice(0, STORY_FRAMES);
          for (const [index, path] of frames.entries()) {
            tile = frames.length > 1 ? index + 1 : 0;
            const { data: done } = await admin.from('social_publications').select('external_id')
              .eq('post_id', postId).eq('channel', channel).eq('status', 'published').neq('tile', tile);
            const exclude = ((done || []) as Row[]).map((row) => text(row.external_id)).filter(Boolean);
            await publishChannel(admin, account, post, channel, format, [path], message, tile, exclude, videos.has(path));
            if (index < frames.length - 1) await sleep(1500);
          }
        } else {
          await publishChannel(admin, account, post, channel, format, paths, message);
        }
      } catch (error) {
        const failure = `${SOCIAL_CHANNEL_LABELS[channel]}${tile ? ` (klatka ${tile})` : ''}: ${errorMessage(error)}`.slice(0, 2000);
        errors.push(failure);
        const { data: publication } = await admin.from('social_publications').select('id, status').eq('post_id', postId).eq('channel', channel).eq('tile', tile).maybeSingle();
        if (publication && publication.status !== 'published') {
          // Niepewny wynik wysyłki i braki sprzed wysyłki nie zmieniają stanu kanału (bez ryzyka podwójnej publikacji).
          const keep = error instanceof UncertainPublishError || error instanceof PrecheckError;
          await admin.from('social_publications').update(keep ? { error: failure } : { status: 'failed', error: failure }).eq('id', publication.id);
        }
      }
    }
  } catch (error) {
    errors.push(errorMessage(error));
  }
  const { data: finished, error: finishError } = await admin.rpc('social_publish_finish', {
    p_post_id: postId, p_ok: errors.length === 0, p_error: errors.length ? errors.join(' ').slice(0, 2000) : null, p_actor: actorId,
  });
  if (finishError) console.error('[social-publish] finish', finishError.message);
  const result = isObject(finished) ? finished : {};
  return { postId, status: text(result.status) || (errors.length ? 'failed' : 'published'), error: errors.length ? errors.join(' ') : null };
}

/** Publikacja postów w terminie (pg_cron) albo jednego posta („Opublikuj teraz” — `actorId` nie dostaje powiadomienia o błędzie). */
export async function runSocialPublishing(options: { postId?: string | null; actorId?: string | null; limit?: number } = {}) {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc('social_publish_claim', { p_post_id: options.postId ?? null, p_limit: options.limit ?? 5 });
  if (error) throw new Error(`Nie udało się pobrać postów do publikacji: ${error.message}`);
  const ids = (Array.isArray(data) ? data : []).map((item: unknown) => (isObject(item) ? text(item.social_publish_claim) : text(item))).filter(Boolean);
  const results: SocialPublishResult[] = [];
  for (const id of ids) results.push(await publishClaimedPost(admin, id, options.actorId ?? null));
  return results;
}

// Komentarze -----------------------------------------------------------------------------------------------------------

type CommentInput = {
  external_id: string; parent_external_id: string | null; author_name: string; author_external_id: string | null;
  is_own: boolean; message: string; commented_at: string; like_count: number;
};

const commentTime = (value: unknown) => {
  const date = new Date(text(value));
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
};

async function fetchComments(account: SocialMetaAccount, publication: Row): Promise<CommentInput[] | null> {
  if (publication.channel === 'linkedin_page') return linkedInComments(account.linkedinAccount, text(publication.external_id));
  if (!account.connected || !account.pageToken) return null;
  const token = account.pageToken as string;
  if (publication.channel === 'facebook_feed') {
    if (!account.comments.facebookRead) return null;
    const result = await metaGraph<{ data?: Row[] }>(`${publication.external_id}/comments`, {
      token,
      label: 'Komentarze Facebook',
      params: {
        fields: 'id,message,from{id,name},created_time,like_count,comments.limit(50){id,message,from{id,name},created_time,like_count}',
        filter: 'toplevel', order: 'reverse_chronological', limit: 50,
      },
    });
    const map = (item: Row, parent: string | null): CommentInput => ({
      external_id: text(item.id),
      parent_external_id: parent,
      author_name: (isObject(item.from) ? text(item.from.name) : '') || 'Użytkownik Facebooka',
      author_external_id: isObject(item.from) ? text(item.from.id) || null : null,
      is_own: isObject(item.from) && text(item.from.id) === account.pageId,
      message: text(item.message).slice(0, 8000),
      commented_at: commentTime(item.created_time),
      like_count: Math.max(0, Number(item.like_count) || 0),
    });
    return (result.data || []).flatMap((item) => [
      map(item, null),
      ...((isObject(item.comments) && Array.isArray(item.comments.data) ? item.comments.data : []) as Row[]).map((reply) => map(reply, text(item.id))),
    ]).filter((item) => item.external_id);
  }
  if (publication.channel !== 'instagram_feed' || !account.comments.instagram) return null;
  const result = await metaGraph<{ data?: Row[] }>(`${publication.external_id}/comments`, {
    token,
    label: 'Komentarze Instagram',
    params: { fields: 'id,text,username,timestamp,like_count,from{id,username},replies{id,text,username,timestamp,like_count,from{id,username}}', limit: 50 },
  });
  const own = (item: Row) => (isObject(item.from) && text(item.from.id) === account.instagramId)
    || Boolean(account.instagramUsername && text(item.username).toLowerCase() === account.instagramUsername.toLowerCase());
  const map = (item: Row, parent: string | null): CommentInput => ({
    external_id: text(item.id),
    parent_external_id: parent,
    author_name: text(item.username) || (isObject(item.from) ? text(item.from.username) : '') || 'Użytkownik Instagrama',
    author_external_id: isObject(item.from) ? text(item.from.id) || null : null,
    is_own: own(item),
    message: text(item.text).slice(0, 8000),
    commented_at: commentTime(item.timestamp),
    like_count: Math.max(0, Number(item.like_count) || 0),
  });
  return (result.data || []).flatMap((item) => [
    map(item, null),
    ...((isObject(item.replies) && Array.isArray(item.replies.data) ? item.replies.data : []) as Row[]).map((reply) => map(reply, text(item.id))),
  ]).filter((item) => item.external_id);
}

/** Komentarze jednej publikacji: zapis, „ma odpowiedź marki”; zwraca liczbę nowych komentarzy bez odpowiedzi. */
async function syncPublicationComments(admin: SupabaseClient, account: SocialMetaAccount, publication: Row): Promise<number> {
  const comments = await fetchComments(account, publication);
  if (!comments) return 0;
  const platform = socialChannelPlatform(publication.channel as SocialChannel);
  const { data: existingData } = await admin.from('social_comments').select('external_id').eq('publication_id', publication.id);
  const existing = new Set(((existingData || []) as Row[]).map((row) => text(row.external_id)));
  if (comments.length) {
    const { error } = await admin.from('social_comments').upsert(comments.map((comment) => ({
      ...comment,
      company_id: publication.company_id,
      post_id: publication.post_id,
      publication_id: publication.id,
      platform,
    })), { onConflict: 'platform,external_id' });
    if (error) throw new Error(`Nie udało się zapisać komentarzy: ${error.message}`);
  }
  const answered = new Map<string, string>();
  for (const comment of comments) {
    if (!comment.is_own || !comment.parent_external_id) continue;
    const current = answered.get(comment.parent_external_id);
    if (!current || comment.commented_at < current) answered.set(comment.parent_external_id, comment.commented_at);
  }
  for (const [externalId, at] of answered) {
    await admin.from('social_comments').update({ answered_at: at }).eq('platform', platform).eq('external_id', externalId).is('answered_at', null);
  }
  const fresh = comments.filter((comment) => !comment.parent_external_id && !comment.is_own && !existing.has(comment.external_id)
    && !answered.has(comment.external_id)).map((comment) => comment.external_id);
  if (fresh.length) {
    await admin.from('social_comments').update({ notified_at: new Date().toISOString() }).eq('platform', platform).in('external_id', fresh);
  }
  await admin.from('social_publications').update({ comments_synced_at: new Date().toISOString() }).eq('id', publication.id);
  return fresh.length;
}

/**
 * Odświeżenie komentarzy: opublikowane posty z ostatnich 30 dni (harmonogram), posty jednej marki, jeden post albo
 * wskazane publikacje (webhook). Nowe komentarze bez odpowiedzi → jedno powiadomienie autora posta.
 */
export async function syncSocialComments(options: { postId?: string; companyId?: string; publicationIds?: string[]; limit?: number } = {}) {
  const admin = createSupabaseAdminClient();
  let query = admin.from('social_publications').select('id, post_id, company_id, channel, external_id, published_at')
    .eq('status', 'published').not('external_id', 'is', null).in('channel', ['instagram_feed', 'facebook_feed', 'linkedin_page']);
  if (options.postId) query = query.eq('post_id', options.postId);
  else if (options.publicationIds?.length) query = query.in('id', options.publicationIds);
  else {
    query = query.gte('published_at', new Date(Date.now() - 30 * 86_400_000).toISOString());
    if (options.companyId) query = query.eq('company_id', options.companyId);
  }
  const { data, error } = await query.order('published_at', { ascending: false }).limit(options.limit ?? 100);
  if (error) throw new Error(`Nie udało się pobrać opublikowanych postów: ${error.message}`);
  const accounts = new Map<string, SocialMetaAccount>();
  const freshByPost = new Map<string, number>();
  const errors: string[] = [];
  let synced = 0;
  for (const publication of (data || []) as Row[]) {
    const companyId = String(publication.company_id);
    let account = accounts.get(companyId);
    if (!account) {
      account = await loadMetaAccount(admin, companyId);
      accounts.set(companyId, account);
    }
    try {
      const fresh = await syncPublicationComments(admin, account, publication);
      synced += 1;
      if (fresh) freshByPost.set(String(publication.post_id), (freshByPost.get(String(publication.post_id)) || 0) + fresh);
    } catch (syncError) {
      errors.push(`${SOCIAL_CHANNEL_LABELS[publication.channel as SocialChannel] || 'Social media'}: ${errorMessage(syncError)}`);
    }
  }
  for (const [postId, count] of freshByPost) {
    const { error: notifyError } = await admin.rpc('social_comments_notify', { p_post_id: postId, p_count: count });
    if (notifyError) console.error('[social-comments] notify', notifyError.message);
  }
  return { publications: (data || []).length, synced, newComments: Array.from(freshByPost.values()).reduce((sum, value) => sum + value, 0), errors };
}

/** Odpowiedź marki na komentarz (strona Facebook / profil Instagram / strona LinkedIn) — zapis w bazie i „ma odpowiedź”. */
export async function replyAsBrand(comment: Row, message: string, employeeId: string) {
  const admin = createSupabaseAdminClient();
  if (comment.platform === 'linkedin') return replyAsLinkedInPage(admin, comment, message, employeeId);
  const account = await loadMetaAccount(admin, String(comment.company_id));
  const facebook = comment.platform === 'facebook';
  if (facebook ? !account.comments.facebookReply : !account.comments.instagram) {
    throw Object.assign(new Error(facebook
      ? `Odpowiedzi na Facebooku wymagają uprawnień pages_read_user_content i pages_manage_engagement — ${REAUTHORIZE}.`
      : `Odpowiedzi na Instagramie wymagają uprawnienia instagram_manage_comments i połączonego konta Instagram — ${REAUTHORIZE}.`), { status: 422 });
  }
  const root = text(comment.parent_external_id) || text(comment.external_id);
  let result: { id?: string };
  try {
    result = await metaGraph(facebook ? `${root}/comments` : `${root}/replies`, {
      token: account.pageToken as string, method: 'POST', label: facebook ? 'Facebook' : 'Instagram', params: { message },
    });
  } catch (error) {
    throw Object.assign(new Error(errorMessage(error)), { status: 502 });
  }
  const now = new Date().toISOString();
  if (result.id) {
    await admin.from('social_comments').upsert({
      company_id: comment.company_id,
      post_id: comment.post_id,
      publication_id: comment.publication_id,
      platform: comment.platform,
      external_id: text(result.id),
      parent_external_id: root,
      author_name: facebook ? account.pageName || 'Strona marki' : account.instagramUsername || 'Profil marki',
      author_external_id: facebook ? account.pageId : account.instagramId,
      is_own: true,
      message,
      commented_at: now,
      replied_by: employeeId,
    }, { onConflict: 'platform,external_id' });
  }
  await admin.from('social_comments').update({ answered_at: now }).eq('platform', comment.platform).eq('external_id', root).is('answered_at', null);
}

/** Odpowiedź strony LinkedIn: zawsze w wątku komentarza najwyższego poziomu. */
async function replyAsLinkedInPage(admin: SupabaseClient, comment: Row, message: string, employeeId: string) {
  const account = await loadLinkedInAccount(admin, String(comment.company_id));
  const { data: publication } = await admin.from('social_publications').select('external_id').eq('id', comment.publication_id).maybeSingle();
  const postUrn = text((publication as Row | null)?.external_id);
  if (!postUrn) throw Object.assign(new Error('Nie znaleziono posta LinkedIn tego komentarza.'), { status: 404 });
  const root = text(comment.parent_external_id) || text(comment.external_id);
  let id: string | null;
  try {
    id = await replyOnLinkedIn(account, postUrn, root, message);
  } catch (error) {
    const status = Number((error as { status?: unknown })?.status) === 422 ? 422 : 502;
    throw Object.assign(new Error(errorMessage(error)), { status });
  }
  const now = new Date().toISOString();
  if (id) {
    await admin.from('social_comments').upsert({
      company_id: comment.company_id,
      post_id: comment.post_id,
      publication_id: comment.publication_id,
      platform: 'linkedin',
      external_id: id,
      parent_external_id: root,
      author_name: account.organizationName || 'Strona marki',
      author_external_id: account.organizationId ? `urn:li:organization:${account.organizationId}` : null,
      is_own: true,
      message,
      commented_at: now,
      replied_by: employeeId,
    }, { onConflict: 'platform,external_id' });
  }
  await admin.from('social_comments').update({ answered_at: now }).eq('platform', 'linkedin').eq('external_id', root).is('answered_at', null);
}

/** Publikacje odpowiadające zdarzeniom webhooka (post strony albo media Instagram). */
export async function publicationsForExternalIds(admin: SupabaseClient, ids: { facebook: string[]; instagram: string[] }) {
  const found: string[] = [];
  if (ids.facebook.length) {
    const { data } = await admin.from('social_publications').select('id').eq('channel', 'facebook_feed').in('external_id', ids.facebook);
    found.push(...((data || []) as Row[]).map((row) => String(row.id)));
  }
  if (ids.instagram.length) {
    const { data } = await admin.from('social_publications').select('id').eq('channel', 'instagram_feed').in('external_id', ids.instagram);
    found.push(...((data || []) as Row[]).map((row) => String(row.id)));
  }
  return Array.from(new Set(found));
}

// Oznaczenia (u338): lokalizacja, oznaczone konta i współtwórcy w publikacji, oznaczenia naszych kont, stan współpracy ----

const TAG_PARAMS = ['user_tags', 'location_id', 'collaborators'];
const tagsJson = (value: unknown[]) => (value.length ? JSON.stringify(value) : null);

/** Adres strony miejsca („ul. X 1, 00-001 Miasto”) z pola `location` Graph API. */
const pageAddress = (location: Row | null) => (location
  ? [text(location.street), [text(location.zip), text(location.city)].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  : '').slice(0, 200);

/** Strona ma adres albo współrzędne — Instagram przyjmie ją jako lokalizację. */
const pageHasLocation = (location: Row | null) =>
  Boolean(location && (location.latitude != null || text(location.street) || text(location.city)));

/**
 * Strona na Facebooku do lokalizacji posta — z numeru ID, linku z ID albo nazwy strony w adresie (odczyt tokenem strony
 * marki). `hasLocation: false` — strona bez adresu (Instagram jej nie przyjmie); null — nie udało się sprawdzić.
 */
export async function resolveFacebookPage(companyId: string, input: string): Promise<{
  pageId: string; name: string | null; address: string; hasLocation: boolean | null;
}> {
  const pageId = facebookPageIdFromInput(input);
  const slug = pageId ? null : facebookPageSlugFromInput(input);
  if (!pageId && !slug) fail('Wklej link do strony miejsca na Facebooku albo jej numer ID (na Facebooku: Informacje → Przejrzystość strony).');
  const account = await loadMetaAccount(createSupabaseAdminClient(), companyId);
  const unchecked = () => ({ pageId: pageId as string, name: null, address: '', hasLocation: null });
  if (!account.pageToken) {
    if (pageId) return unchecked();
    fail('Bez połączenia z Meta nie odczytam strony po nazwie — wklej numer ID strony (Informacje → Przejrzystość strony).');
  }
  try {
    const page = await metaGraph<{ id?: string; name?: string; location?: Row }>((pageId || slug) as string, {
      token: account.pageToken as string, label: 'Facebook', params: { fields: 'id,name,location' },
    });
    const id = text(page.id);
    if (!/^[0-9]{5,25}$/.test(id)) throw new Error('Facebook nie zwrócił ID strony.');
    const location = isObject(page.location) ? page.location : null;
    return { pageId: id, name: text(page.name) || null, address: pageAddress(location), hasLocation: pageHasLocation(location) };
  } catch {
    if (pageId) return unchecked();
    fail('Nie udało się odczytać strony z Facebooka — wklej numer ID strony (na Facebooku: Informacje → Przejrzystość strony).');
  }
}

// Podpowiedzi miejsc i kont (u504) -------------------------------------------------------------------------------------

/** `appsecret_proof` do zapytań tokenem użytkownika (Meta wymaga go np. przy wyszukiwaniu stron); null — brak sekretu aplikacji. */
function appSecretProof(token: string): string | null {
  const secret = process.env.META_APP_SECRET;
  return secret ? createHmac('sha256', secret).update(token).digest('hex') : null;
}

/** Token użytkownika, który połączył Meta z marką (tylko serwer); null — brak albo nie da się odczytać. */
async function loadMetaUserToken(admin: SupabaseClient, companyId: string): Promise<string | null> {
  const { data } = await admin.from('marketing_integrations').select('credentials_encrypted')
    .eq('company_id', companyId).eq('provider', 'meta').maybeSingle();
  const encrypted = (data as Row | null)?.credentials_encrypted;
  if (!encrypted) return null;
  try {
    return text(decryptMarketingCredentials<MetaCredentials>(String(encrypted)).user_access_token) || null;
  } catch {
    return null;
  }
}

/** Limit zapytań podpowiedzi do Meta na konto (okno 10 min) — wpisywanie nie zużyje limitów Graph API marki. */
const suggestCalls = new Map<string, number[]>();
function suggestAllowed(key: string, limit: number): boolean {
  const now = Date.now();
  const recent = (suggestCalls.get(key) || []).filter((at) => now - at < 10 * 60_000);
  if (recent.length >= limit) {
    suggestCalls.set(key, recent);
    return false;
  }
  recent.push(now);
  if (suggestCalls.size > 500) suggestCalls.clear();
  suggestCalls.set(key, recent);
  return true;
}

/** Wyszukiwanie stron odrzucone przez Metę (brak funkcji aplikacji) — integracja → do kiedy nie pytamy ponownie i dlaczego. */
const placeSearchBlocked = new Map<string, { until: number; problem: string }>();
const PLACE_SEARCH_FEATURE = 'Facebook nie udostępnia aplikacji wyszukiwania stron (wymaga funkcji „Page Public Metadata Access” po weryfikacji w Meta) — wybierz miejsce z Lokalizacji albo wklej link do strony.';

/**
 * Strony miejsc na Facebooku pasujące do nazwy (`/pages/search`, token użytkownika z `appsecret_proof`). Meta zwraca wyniki
 * aplikacjom z funkcją „Page Public Metadata Access” (App Review) — bez niej `available: false` z wyjaśnieniem (sprawdzamy
 * ponownie po godzinie, więc po przyznaniu funkcji wyszukiwanie zacznie działać samo).
 */
export async function searchFacebookPlaces(companyId: string, query: string): Promise<{
  places: Array<{ pageId: string; name: string; address: string; hasLocation: boolean }>;
  available: boolean;
  problem: string | null;
}> {
  const admin = createSupabaseAdminClient();
  const account = await loadMetaAccount(admin, companyId);
  if (!account.connected || !account.pageToken) {
    return { places: [], available: false, problem: 'Meta nie jest połączona z marką — wklej link do strony miejsca na Facebooku.' };
  }
  const key = account.integrationId || companyId;
  const blocked = placeSearchBlocked.get(key);
  if (blocked && blocked.until > Date.now()) return { places: [], available: false, problem: blocked.problem };
  if (!suggestAllowed(`places:${key}`, 60)) {
    return { places: [], available: true, problem: 'Dużo wyszukiwań naraz — spróbuj za kilka minut albo wklej link do strony miejsca.' };
  }
  const token = (await loadMetaUserToken(admin, companyId)) || account.pageToken;
  const proof = appSecretProof(token);
  try {
    const result = await metaGraph<{ data?: unknown[] }>('pages/search', {
      token, label: 'Facebook — wyszukiwanie miejsc', timeoutMs: 8000,
      params: { q: query, fields: 'id,name,location', limit: 10, ...(proof ? { appsecret_proof: proof } : {}) },
    });
    const places = (Array.isArray(result.data) ? result.data : []).filter(isObject).map((item) => {
      const location = isObject(item.location) ? item.location : null;
      return { pageId: text(item.id), name: text(item.name).trim().slice(0, 120), address: pageAddress(location), hasLocation: pageHasLocation(location) };
    }).filter((item) => /^[0-9]{5,25}$/.test(item.pageId) && item.name);
    return { places, available: true, problem: null };
  } catch (error) {
    if (error instanceof MetaGraphError && !error.transient) {
      // Bez funkcji aplikacji Meta odpowiada różnie: (#10) z opisem uprawnienia, (#100) „missing permission or reviewable
      // feature” albo samo „Authorization Error” — każdy trwały błąd poza wygasłym tokenem traktujemy jak brak funkcji (u576).
      const problem = error.code === 190 ? `${error.message} Do tego czasu wybierz miejsce z Lokalizacji albo wklej link do strony.`.slice(0, 400)
        : PLACE_SEARCH_FEATURE;
      // Wygasły token — bez pamięci (po „Odśwież dostęp” wyszukiwanie od razu próbuje ponownie).
      if (error.code !== 190) placeSearchBlocked.set(key, { until: Date.now() + 60 * 60_000, problem });
      console.warn('[social-places] search', errorMessage(error));
      return { places: [], available: false, problem };
    }
    return { places: [], available: true, problem: 'Facebook chwilowo nie odpowiada — spróbuj za chwilę albo wklej link do strony miejsca.' };
  }
}

export type InstagramProfile = { username: string; name: string | null; pictureUrl: string | null; followers: number | null };

/** Sprawdzone konta Instagram (konto marki:nazwa) — 24 h znalezione, 1 h nieznalezione. */
const profileLookups = new Map<string, { at: number; profile: InstagramProfile | null }>();

/**
 * Konto Instagram o dokładnie tej nazwie (`business_discovery` — Instagram zwraca tylko konta firmowe i twórców).
 * `checked: false` — nie udało się sprawdzić (brak połączenia, limit, chwilowy błąd), wtedy nie wiemy, czy konto istnieje.
 */
export async function lookupInstagramAccount(companyId: string, username: string): Promise<{ profile: InstagramProfile | null; checked: boolean }> {
  if (!/^[a-z0-9._]{1,30}$/.test(username)) return { profile: null, checked: false };
  const account = await loadMetaAccount(createSupabaseAdminClient(), companyId);
  if (!account.pageToken || !account.instagramId) return { profile: null, checked: false };
  const key = `${account.instagramId}:${username}`;
  const cached = profileLookups.get(key);
  if (cached && Date.now() - cached.at < (cached.profile ? 24 : 1) * 3600_000) return { profile: cached.profile, checked: true };
  if (!suggestAllowed(`accounts:${account.instagramId}`, 80)) return { profile: null, checked: false };
  const remember = (profile: InstagramProfile | null) => {
    if (profileLookups.size > 2000) profileLookups.clear();
    profileLookups.set(key, { at: Date.now(), profile });
    return { profile, checked: true };
  };
  try {
    const result = await metaGraph<{ business_discovery?: unknown }>(account.instagramId, {
      token: account.pageToken, label: 'Instagram — konto', timeoutMs: 8000,
      params: { fields: `business_discovery.username(${username}){username,name,profile_picture_url,followers_count}` },
    });
    const found = isObject(result.business_discovery) ? result.business_discovery : null;
    const name = found ? text(found.username).toLowerCase() : '';
    if (!found || !/^[a-z0-9._]{1,30}$/.test(name)) return remember(null);
    const picture = text(found.profile_picture_url);
    const followers = Number(found.followers_count);
    return remember({
      username: name,
      name: text(found.name).trim().slice(0, 120) || null,
      pictureUrl: /^https:\/\/\S+$/.test(picture) ? picture : null,
      followers: Number.isFinite(followers) && followers >= 0 ? followers : null,
    });
  } catch (error) {
    // Brak uprawnień, wygasły token, limit, chwilowy błąd — nie wiemy, czy konto istnieje.
    if (!(error instanceof MetaGraphError) || error.transient || error.code === 190 || error.code === 10
      || (error.code !== null && error.code >= 200 && error.code <= 299)) {
      return { profile: null, checked: false };
    }
    // Konto osobiste, prywatne albo nieistniejące — Meta zwraca błąd „nie znaleziono”.
    return remember(null);
  }
}

/**
 * Zapis oznaczeń naszych kont. Pierwszy odczyt platformy marki — bez powiadomień (stare oznaczenia); później powiadamiamy
 * o nowych z ostatnich 14 dni (`notify: true` — zawsze, np. wzmianka z webhooka).
 */
async function saveMentions(admin: SupabaseClient, companyId: string, found: Row[], notify = false): Promise<number> {
  const unique = Array.from(new Map(found.map((row) => [`${row.platform}:${row.external_id}`, row])).values());
  if (!unique.length) return 0;
  const platforms = Array.from(new Set(unique.map((row) => text(row.platform))));
  const { data: known, error: knownError } = await admin.from('social_mentions').select('platform, external_id')
    .eq('company_id', companyId).in('platform', platforms);
  if (knownError) throw new Error(`Nie udało się odczytać oznaczeń: ${knownError.message}`);
  const knownKeys = new Set(((known || []) as Row[]).map((row) => `${row.platform}:${row.external_id}`));
  const knownPlatforms = new Set(((known || []) as Row[]).map((row) => text(row.platform)));
  const fresh = unique.filter((row) => !knownKeys.has(`${row.platform}:${row.external_id}`));
  if (!fresh.length) return 0;
  const cutoff = Date.now() - 14 * 86_400_000;
  const now = new Date().toISOString();
  const rows = fresh.map((row) => {
    const time = Date.parse(text(row.mentioned_at));
    const quiet = !notify && (!knownPlatforms.has(text(row.platform)) || (Number.isFinite(time) && time < cutoff));
    return { ...row, company_id: companyId, notified_at: quiet ? now : null };
  });
  const { data: inserted, error } = await admin.from('social_mentions')
    .upsert(rows, { onConflict: 'company_id,platform,external_id', ignoreDuplicates: true }).select('id, notified_at');
  if (error) throw new Error(`Nie udało się zapisać oznaczeń: ${error.message}`);
  const ids = ((inserted || []) as Row[]).filter((row) => !row.notified_at).map((row) => String(row.id));
  if (ids.length) {
    const { error: notifyError } = await admin.rpc('social_mentions_notify', { p_ids: ids });
    if (notifyError) console.error('[social-mentions] notify', notifyError.message);
  }
  return ids.length;
}

/** Oznaczenia naszych kont przez inne konta: Instagram — zdjęcia (`/tags`), Facebook — posty oznaczające stronę (`/tagged`). */
export async function syncSocialMentions(options: { companyId?: string } = {}) {
  const admin = createSupabaseAdminClient();
  let query = admin.from('marketing_integrations').select('company_id').eq('provider', 'meta').eq('status', 'connected');
  if (options.companyId) query = query.eq('company_id', options.companyId);
  const { data, error } = await query;
  if (error) throw new Error(`Nie udało się pobrać połączeń Meta: ${error.message}`);
  const errors: string[] = [];
  let mentions = 0;
  const companies = Array.from(new Set(((data || []) as Row[]).map((row) => text(row.company_id)).filter(Boolean)));
  for (const companyId of companies) {
    const account = await loadMetaAccount(admin, companyId);
    if (!account.connected || !account.pageToken) continue;
    const token = account.pageToken;
    const found: Row[] = [];
    if (account.instagramId && hasMetaScope(account.scopes, 'instagram_basic')) {
      try {
        const media = await metaGraph<{ data?: Row[] }>(`${account.instagramId}/tags`, {
          token, label: 'Instagram — oznaczenia', params: { fields: 'id,caption,permalink,timestamp,username', limit: 25 },
        });
        for (const item of media.data || []) {
          if (!text(item.id)) continue;
          found.push({
            platform: 'instagram', kind: 'tag', external_id: text(item.id), author_name: null,
            author_username: text(item.username) || null, message: text(item.caption).slice(0, 2000) || null,
            permalink: text(item.permalink) || null, mentioned_at: text(item.timestamp) || null,
          });
        }
      } catch (tagError) {
        errors.push(errorMessage(tagError));
      }
    }
    if (account.pageId) {
      try {
        const posts = await metaGraph<{ data?: Row[] }>(`${account.pageId}/tagged`, {
          token, label: 'Facebook — oznaczenia', params: { fields: 'id,message,permalink_url,created_time,from{id,name}', limit: 25 },
        });
        for (const item of posts.data || []) {
          if (!text(item.id) || (isObject(item.from) && text(item.from.id) === account.pageId)) continue;
          found.push({
            platform: 'facebook', kind: 'tag', external_id: text(item.id), author_username: null,
            author_name: isObject(item.from) ? text(item.from.name) || null : null, message: text(item.message).slice(0, 2000) || null,
            permalink: text(item.permalink_url) || null, mentioned_at: text(item.created_time) || null,
          });
        }
      } catch (tagError) {
        errors.push(errorMessage(tagError));
      }
    }
    try {
      mentions += await saveMentions(admin, companyId, found);
    } catch (saveError) {
      errors.push(errorMessage(saveError));
    }
  }
  return { mentions, mentionErrors: errors };
}

/** Webhook Instagram `mentions`: @wzmianka naszego konta w opisie (media) albo w komentarzu cudzego posta. */
export async function recordInstagramMention(igUserId: string, mediaId: string, commentId: string | null) {
  if (!/^[0-9]{1,30}$/.test(igUserId) || !/^[0-9]{1,30}$/.test(mediaId) || (commentId && !/^[0-9]{1,30}$/.test(commentId))) return 0;
  const admin = createSupabaseAdminClient();
  const { data } = await admin.from('marketing_integrations').select('company_id, settings').eq('provider', 'meta').eq('status', 'connected');
  const integration = ((data || []) as Row[]).find((row) => isObject(row.settings) && text(row.settings.instagram_account_id) === igUserId);
  if (!integration) return 0;
  const companyId = text(integration.company_id);
  const account = await loadMetaAccount(admin, companyId);
  if (!account.pageToken || account.instagramId !== igUserId) return 0;
  const token = account.pageToken;
  let found: Row | null = null;
  if (commentId) {
    const result = await metaGraph<{ mentioned_comment?: Row }>(igUserId, {
      token, label: 'Instagram — wzmianka', params: { fields: `mentioned_comment.comment_id(${commentId}){id,text,timestamp,username,media{permalink}}` },
    });
    const comment = result.mentioned_comment;
    if (isObject(comment)) {
      found = {
        platform: 'instagram', kind: 'mention', external_id: `comment:${text(comment.id) || commentId}`, author_name: null,
        author_username: text(comment.username) || null, message: text(comment.text).slice(0, 2000) || null,
        permalink: isObject(comment.media) ? text(comment.media.permalink) || null : null, mentioned_at: text(comment.timestamp) || null,
      };
    }
  } else {
    const result = await metaGraph<{ mentioned_media?: Row }>(igUserId, {
      token, label: 'Instagram — wzmianka', params: { fields: `mentioned_media.media_id(${mediaId}){id,caption,permalink,timestamp,username}` },
    });
    const media = result.mentioned_media;
    if (isObject(media)) {
      found = {
        platform: 'instagram', kind: 'mention', external_id: `media:${text(media.id) || mediaId}`, author_name: null,
        author_username: text(media.username) || null, message: text(media.caption).slice(0, 2000) || null,
        permalink: text(media.permalink) || null, mentioned_at: text(media.timestamp) || null,
      };
    }
  }
  return found ? saveMentions(admin, companyId, [found], true) : 0;
}

/** Stan zaproszeń współtwórców opublikowanych postów Instagram (14 dni) — przyjęcie i odmowa trafiają do powiadomień. */
export async function syncSocialCollaborators(options: { companyId?: string } = {}) {
  const admin = createSupabaseAdminClient();
  let query = admin.from('social_publications').select('id, post_id, company_id, external_id, collaborators')
    .eq('status', 'published').eq('channel', 'instagram_feed').lte('tile', 1).not('external_id', 'is', null)
    .gte('published_at', new Date(Date.now() - 14 * 86_400_000).toISOString());
  if (options.companyId) query = query.eq('company_id', options.companyId);
  const { data, error } = await query.order('published_at', { ascending: false }).limit(60);
  if (error) throw new Error(`Nie udało się pobrać publikacji: ${error.message}`);
  const publications = (data || []) as Row[];
  if (!publications.length) return { collaborators: 0, collaboratorErrors: [] as string[] };
  const { data: postData } = await admin.from('social_posts').select('id, collaborators')
    .in('id', Array.from(new Set(publications.map((row) => String(row.post_id)))));
  const invited = new Map(((postData || []) as Row[]).map((row) => [String(row.id), Array.isArray(row.collaborators) ? row.collaborators.map(text) : []]));
  const accounts = new Map<string, SocialMetaAccount>();
  const errors: string[] = [];
  let changed = 0;
  for (const publication of publications) {
    if (!(invited.get(String(publication.post_id)) || []).length) continue;
    const companyId = String(publication.company_id);
    let account = accounts.get(companyId);
    if (!account) {
      account = await loadMetaAccount(admin, companyId);
      accounts.set(companyId, account);
    }
    if (!account.pageToken) continue;
    try {
      const result = await metaGraph<{ data?: Row[] }>(`${text(publication.external_id)}/collaborators`, {
        token: account.pageToken, label: 'Instagram — współtwórcy',
      });
      const current = (result.data || []).map((item) => {
        const status = text(item.invite_status).toLowerCase();
        return {
          username: text(item.username).toLowerCase(),
          status: status.startsWith('acc') ? 'accepted' : status.startsWith('dec') ? 'declined' : 'pending',
        };
      }).filter((item) => /^[a-z0-9._]{1,30}$/.test(item.username));
      const previous = new Map((Array.isArray(publication.collaborators) ? publication.collaborators : [])
        .filter(isObject).map((item: Row) => [text(item.username), text(item.status)]));
      for (const item of current) {
        if (item.status !== 'pending' && previous.get(item.username) !== item.status) {
          const { error: notifyError } = await admin.rpc('social_collab_notify', {
            p_publication_id: publication.id, p_username: item.username, p_status: item.status,
          });
          if (notifyError) console.error('[social-collaborators] notify', notifyError.message);
          changed += 1;
        }
      }
      await updatePublication(admin, String(publication.id), { collaborators: current, collaborators_synced_at: new Date().toISOString() });
    } catch (collabError) {
      errors.push(errorMessage(collabError));
    }
  }
  return { collaborators: changed, collaboratorErrors: errors };
}
