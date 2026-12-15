import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { NativeContext } from '@/lib/native/auth';
import { text, uuidOrNull, type Row } from '@/lib/social/socialCommon.server';
import { materialAccess, materialsAlbum, materialsAlbums, type MaterialCompany } from './materials.server';

/*
 * Zdjęcia z Materiałów do wyboru w innych modułach — jedno źródło dla Prezentacji („Baza zdjęć”) i Social media („Z Materiałów”,
 * u501): drzewo marek i folderów z liczbą zdjęć i okładką, albumy, zdjęcia folderu, albumu albo wszystkie (najnowsze najpierw),
 * wyszukiwanie po nazwie. Token pracownika — RLS Materiałów (marki z dostępem, „Materiały — podgląd”).
 */

export const MATERIAL_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Zdjęcie z Materiałów w oknie wyboru (`media` — zawsze `null`: zdjęcie dopiero trzeba wybrać). */
export type MaterialPickPhoto = {
  id: string;
  name: string;
  thumbnailUrl: string | null;
  url: null;
  width: number | null;
  height: number | null;
  media: null;
};

/** Folder w drzewie (`photos` — w samym folderze, `total` — z podfolderami, `coverUrl` — najnowsze zdjęcie). */
export type MaterialPhotoFolder = {
  id: string;
  parentId: string | null;
  name: string;
  systemKey: string | null;
  photos: number;
  total: number;
  coverUrl: string | null;
};

/** Marka w drzewie: zdjęcia w głównym folderze marki, wszystkie, foldery (płasko, z `parentId`); `canUpload` — prawo zmian. */
export type MaterialPhotoBrand = {
  companyId: string;
  companyName: string;
  canUpload: boolean;
  photos: number;
  total: number;
  coverUrl: string | null;
  folders: MaterialPhotoFolder[];
};

/** Album Materiałów w oknie wyboru. */
export type MaterialAlbumOption = { id: string; companyId: string; companyName: string; name: string; count: number; thumbnailUrl: string | null };

export type MaterialPhotosReply = { photos: MaterialPickPhoto[]; hasMore?: boolean; problem?: string };

const num = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/** Tekst wyszukiwania bezpieczny w filtrze PostgREST (bez `%`, `,`, nawiasów i `\`), do 80 znaków. */
export const materialSearchText = (value: unknown) => text(value).trim().slice(0, 80).replace(/[%,()\\]/g, ' ').trim();

export async function signMaterialPaths(client: SupabaseClient, bucket: string, paths: string[], ttl = 3600) {
  const urls = new Map<string, string>();
  const unique = Array.from(new Set(paths.filter(Boolean)));
  for (let start = 0; start < unique.length; start += 100) {
    const { data } = await client.storage.from(bucket).createSignedUrls(unique.slice(start, start + 100), ttl);
    for (const item of data || []) if (item?.signedUrl && item.path) urls.set(item.path, item.signedUrl);
  }
  return urls;
}

type RowsPage = PromiseLike<{ data: unknown[] | null; error: { message?: string } | null }>;

/** Wszystkie wiersze stronami po 1000 (limit PostgREST), najwyżej `max`. */
async function allRows(build: (from: number, to: number) => RowsPage, max: number): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await build(from, Math.min(from + 1000, max) - 1);
    if (error) throw new Error(error.message || 'Nie udało się pobrać danych Materiałów.');
    rows.push(...((data || []) as Row[]));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

/** Folder i wszystkie jego podfoldery (wiersze `id`, `parent_id` jednej marki). */
function folderSubtree(rows: Row[], rootId: string): string[] {
  const result = new Set<string>([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const row of rows) {
      const id = String(row.id).toLowerCase();
      const parent = row.parent_id ? String(row.parent_id).toLowerCase() : null;
      if (parent && result.has(parent) && !result.has(id)) {
        result.add(id);
        added = true;
      }
    }
  }
  return Array.from(result);
}

/**
 * Drzewo zdjęć: marki z dostępem do Materiałów i ich foldery (kolejność jak w Materiałach: domyślne foldery marki, potem
 * alfabetycznie) z liczbą zdjęć JPEG, PNG i WebP w folderze i razem z podfolderami oraz okładką — najnowszym zdjęciem.
 * Liczy do 20 000 zdjęć (RLS — tylko pliki i foldery z dostępem).
 */
export async function materialPhotoTree(ctx: NativeContext, companies: MaterialCompany[]): Promise<MaterialPhotoBrand[]> {
  if (!companies.length) return [];
  const ids = companies.map((company) => company.id);
  const [folderRows, fileRows] = await Promise.all([
    allRows((from, to) => ctx.supabase.from('material_folders').select('id, company_id, parent_id, name, system_key, sort_order')
      .in('company_id', ids).order('id').range(from, to), 5_000),
    allRows((from, to) => ctx.supabase.from('material_files').select('id, company_id, folder_id, thumbnail_path, storage_path')
      .in('company_id', ids).eq('status', 'ready').in('mime_type', MATERIAL_IMAGE_TYPES)
      .order('updated_at', { ascending: false }).order('id').range(from, to), 20_000),
  ]);
  type Folder = { id: string; companyId: string; parentId: string | null; name: string; systemKey: string | null; sortOrder: number };
  const folders: Folder[] = folderRows.map((row) => ({
    id: String(row.id).toLowerCase(), companyId: String(row.company_id).toLowerCase(),
    parentId: row.parent_id ? String(row.parent_id).toLowerCase() : null, name: text(row.name) || 'Folder',
    systemKey: row.system_key ? text(row.system_key) : null, sortOrder: Number(row.sort_order) || 0,
  }));
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const rootKey = (companyId: string) => `company:${companyId.toLowerCase()}`;
  const direct = new Map<string, number>();
  const total = new Map<string, number>();
  const cover = new Map<string, string>();
  // Pliki od najnowszych: pierwsze zdjęcie w folderze lub podfolderze to okładka folderu i wszystkich folderów nad nim.
  for (const row of fileRows) {
    const companyId = String(row.company_id).toLowerCase();
    const own = row.folder_id ? String(row.folder_id).toLowerCase() : null;
    if (own && !byId.has(own)) continue;
    const path = text(row.thumbnail_path) || text(row.storage_path);
    const ownKey = own || rootKey(companyId);
    direct.set(ownKey, (direct.get(ownKey) || 0) + 1);
    const chain: string[] = [];
    let current = own ? byId.get(own) : undefined;
    for (let depth = 0; current && depth < 40; depth++) {
      chain.push(current.id);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    chain.push(rootKey(companyId));
    for (const key of chain) {
      total.set(key, (total.get(key) || 0) + 1);
      if (path && !cover.has(key)) cover.set(key, path);
    }
  }
  const urls = await signMaterialPaths(ctx.supabase, 'materials', Array.from(cover.values()));
  const coverUrl = (key: string) => {
    const path = cover.get(key);
    return path ? urls.get(path) || null : null;
  };
  const order = (a: Folder, b: Folder) =>
    Number(!a.systemKey) - Number(!b.systemKey) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'pl', { numeric: true });
  return companies.map((company) => {
    const key = rootKey(company.id);
    const list: MaterialPhotoFolder[] = folders.filter((folder) => folder.companyId === company.id.toLowerCase()).sort(order)
      .map((folder) => ({
        id: folder.id, parentId: folder.parentId, name: folder.name, systemKey: folder.systemKey,
        photos: direct.get(folder.id) || 0, total: total.get(folder.id) || 0, coverUrl: coverUrl(folder.id),
      }));
    return {
      companyId: company.id, companyName: company.name, canUpload: company.access.manage,
      photos: direct.get(key) || 0, total: total.get(key) || 0, coverUrl: coverUrl(key), folders: list,
    };
  });
}

/**
 * Zdjęcia folderu Materiałów (`folderId`) albo głównego folderu marki (`companyId`) — po nazwie, stronami po 120. Z wyszukiwaniem —
 * w folderze i wszystkich jego podfolderach (w głównym folderze marki — w całej marce).
 */
export async function materialFolderPhotos(
  ctx: NativeContext, folderId: string | null, companyId: string | null, search: string, offset: number,
): Promise<MaterialPhotosReply> {
  let company = companyId;
  let scope: string[] | null = null;
  if (folderId) {
    const { data, error } = await ctx.supabase.from('material_folders').select('id, company_id').eq('id', folderId).maybeSingle();
    if (error || !data) return { photos: [], problem: 'Nie znaleziono folderu albo nie masz do niego dostępu.' };
    company = String((data as Row).company_id);
    if (search) {
      const rows = await allRows((from, to) => ctx.supabase.from('material_folders').select('id, parent_id').eq('company_id', company!)
        .order('id').range(from, to), 5_000);
      scope = folderSubtree(rows, folderId);
      // Bardzo duże poddrzewo — wyszukiwanie w całej marce (adres zapytania ma swój limit długości).
      if (scope.length > 150) scope = null;
    }
  }
  if (!company) return { photos: [] };
  let query = ctx.supabase.from('material_files').select('id, name, storage_path, thumbnail_path, width, height')
    .eq('company_id', company).eq('status', 'ready').in('mime_type', MATERIAL_IMAGE_TYPES);
  if (search) {
    query = query.ilike('name', `%${search}%`);
    if (scope) query = query.in('folder_id', scope);
  } else {
    query = folderId ? query.eq('folder_id', folderId) : query.is('folder_id', null);
  }
  const { data, error } = await query.order('name').order('id').range(offset, offset + 120);
  if (error) return { photos: [], problem: 'Materiały nie są dostępne albo nie masz do nich dostępu.' };
  const rows = ((data || []) as Row[]).slice(0, 120);
  const urls = await signMaterialPaths(ctx.supabase, 'materials', rows.map((row) => text(row.thumbnail_path) || text(row.storage_path)));
  return {
    hasMore: ((data || []) as Row[]).length > 120,
    photos: rows.map((row): MaterialPickPhoto => ({
      id: String(row.id), name: text(row.name) || 'Zdjęcie', thumbnailUrl: urls.get(text(row.thumbnail_path) || text(row.storage_path)) || null,
      url: null, width: num(row.width), height: num(row.height), media: null,
    })),
  };
}

/**
 * Zdjęcia do wyboru: album (`album`, w kolejności albumu), folder (`folder`) albo główny folder marki (`company`), a bez nich —
 * wszystkie zdjęcia Materiałów (najnowsze najpierw, stronami po 120). `q` — wyszukiwanie po nazwie (`materialSearchText`).
 * `noAccess` — komunikat, gdy pracownik nie ma dostępu do Materiałów.
 */
export async function materialPickPhotos(
  ctx: NativeContext, params: URLSearchParams, options: { noAccess?: string } = {},
): Promise<MaterialPhotosReply> {
  const search = materialSearchText(params.get('q'));
  const albumId = uuidOrNull(params.get('album'));
  if (albumId) {
    const reply = await materialsAlbum(ctx, albumId).catch(() => null);
    if (!reply) return { photos: [], problem: 'Nie znaleziono albumu albo nie masz do niego dostępu.' };
    const needle = search.toLocaleLowerCase('pl');
    return {
      photos: reply.files.filter((file) => MATERIAL_IMAGE_TYPES.includes(file.mime.toLowerCase()) && (!needle || file.name.toLocaleLowerCase('pl').includes(needle)))
        .map((file) => ({ id: file.id, name: file.name, thumbnailUrl: file.thumbnailUrl, url: null, width: file.width, height: file.height, media: null })),
    };
  }
  const offset = Math.min(10_000, Math.max(0, Math.round(Number(params.get('offset')) || 0)));
  const folderId = uuidOrNull(params.get('folder'));
  const companyId = uuidOrNull(params.get('company'));
  if (folderId || companyId) return materialFolderPhotos(ctx, folderId, companyId, search, offset);
  let query = ctx.supabase.from('material_files').select('id, name, storage_path, thumbnail_path, width, height')
    .eq('status', 'ready').in('mime_type', MATERIAL_IMAGE_TYPES).order('updated_at', { ascending: false }).range(offset, offset + 120);
  if (search) query = query.ilike('name', `%${search}%`);
  const { data, error } = await query;
  if (error) return { photos: [], problem: 'Materiały nie są dostępne albo nie masz do nich dostępu.' };
  const rows = ((data || []) as Row[]).slice(0, 120);
  const urls = await signMaterialPaths(ctx.supabase, 'materials', rows.map((row) => text(row.thumbnail_path) || text(row.storage_path)));
  const empty = !rows.length && !offset && !(await materialAccess(ctx, null)).view;
  return {
    hasMore: ((data || []) as Row[]).length > 120,
    photos: rows.map((row) => ({
      id: String(row.id), name: text(row.name) || 'Zdjęcie', thumbnailUrl: urls.get(text(row.thumbnail_path) || text(row.storage_path)) || null,
      url: null, width: num(row.width), height: num(row.height), media: null,
    })),
    ...(empty ? { problem: options.noAccess || 'Zdjęcia są w Materiałach — potrzebne uprawnienie „Materiały — podgląd”.' } : {}),
  };
}

/** Albumy Materiałów (marki z dostępem) z nazwą marki, liczbą plików i okładką. */
export async function materialAlbumOptions(ctx: NativeContext): Promise<MaterialAlbumOption[]> {
  const [albumReply, companies] = await Promise.all([
    materialsAlbums(ctx, new URLSearchParams()).catch(() => ({ albums: [] as Array<Record<string, any>> })),
    ctx.supabase.from('my_companies').select('id, name'),
  ]);
  const companyName = new Map(((companies.data || []) as Row[]).map((row) => [String(row.id), text(row.name)]));
  return (albumReply.albums || []).map((album: Record<string, any>) => ({
    id: String(album.id), companyId: String(album.companyId), companyName: companyName.get(String(album.companyId)) || '',
    name: text(album.name) || 'Album', count: Number(album.count) || 0, thumbnailUrl: album.coverUrl || null,
  }));
}
