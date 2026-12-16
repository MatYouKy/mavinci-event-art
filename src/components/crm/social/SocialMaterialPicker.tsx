'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2, Check, ChevronDown, ChevronRight, Folder, FolderTree, Images, Library, Loader2, Search, X, type LucideIcon,
} from 'lucide-react';
import OverlayPortal from '@/components/UI/OverlayPortal';
import { useGlobalLoader } from '@/contexts/GlobalLoaderContext';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { MATERIAL_SYSTEM_FOLDERS, type MaterialSystemFolder } from '@/lib/materials/materialsShared';
import { folderIcon } from '../materials/materialsUi';
import { socialGet, socialPost, type SocialAsset, type SocialAssetDetail } from './socialApi';
import { cardClass, errorMessage, inputClass, primaryButton, secondaryButton } from './socialUi';

/*
 * „Z Materiałów” (u501) — zdjęcia z Materiałów do biblioteki social media marki, jak „Baza zdjęć” w Prezentacjach:
 * wszystkie zdjęcia (najnowsze), albumy i drzewo Materiałów (marki i foldery z liczbą zdjęć), wyszukiwanie po nazwie.
 * Zaznaczone zdjęcia serwer kopiuje do biblioteki (kadry, zgoda klienta z wydarzenia pliku, odnośnik do pliku w Materiałach);
 * zdjęcie, które już jest w bibliotece (z tego pliku albo ta sama treść), ma znacznik „W bibliotece” i nie kopiuje się drugi raz.
 * `single` — wybór jednego zdjęcia do posta (kreator).
 */

type PhotoFolder = { id: string; parentId: string | null; name: string; systemKey: string | null; photos: number; total: number; coverUrl: string | null };
type PhotoBrand = { companyId: string; companyName: string; photos: number; total: number; coverUrl: string | null; folders: PhotoFolder[] };
type AlbumOption = { id: string; companyId: string; companyName: string; name: string; count: number; thumbnailUrl: string | null };
type MaterialsReply = { tree: PhotoBrand[]; albums: AlbumOption[]; canView: boolean; problem: string };
type MaterialPhoto = { id: string; name: string; thumbnailUrl: string | null; width: number | null; height: number | null; assetId: string | null };
type PhotosReply = { photos: MaterialPhoto[]; hasMore: boolean; problem: string };
/** Miejsce w drzewie: `companyId` `null` — lista marek, `folderId` `null` — główny folder marki. */
type Place = { companyId: string | null; folderId: string | null };

const brandKey = (companyId: string) => `company:${companyId}`;
const photoCount = (count: number) => (count ? `${count} zdj.` : 'brak zdjęć');
const iconOf = (systemKey: string | null): LucideIcon =>
  (systemKey && systemKey in MATERIAL_SYSTEM_FOLDERS ? folderIcon(systemKey as MaterialSystemFolder) : Folder);

/** Folder i jego przodkowie od głównego folderu marki. */
function folderPath(brand: PhotoBrand | null | undefined, folderId: string | null): PhotoFolder[] {
  if (!brand || !folderId) return [];
  const byId = new Map(brand.folders.map((folder) => [folder.id, folder]));
  const path: PhotoFolder[] = [];
  let current = byId.get(folderId);
  for (let depth = 0; current && depth < 40; depth++) {
    path.unshift(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return path;
}

export default function SocialMaterialPicker({ companyId, single = false, onClose, onDone }: {
  companyId: string;
  single?: boolean;
  onClose: () => void;
  /** Zdjęcia w bibliotece (dodane teraz albo już wcześniej) w kolejności zaznaczenia. */
  onDone: (assets: SocialAsset[]) => void;
}) {
  const { showLoader, hideLoader } = useGlobalLoader();
  const { showSnackbar } = useSnackbar();
  const [base, setBase] = useState<MaterialsReply | null>(null);
  const [album, setAlbum] = useState<string | null>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const expandedReady = useRef(false);
  const [query, setQuery] = useState('');
  const [photos, setPhotos] = useState<MaterialPhoto[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [problem, setProblem] = useState('');
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<MaterialPhoto[]>([]);

  useEffect(() => {
    socialGet<MaterialsReply>('materials', { company: companyId })
      .then(setBase)
      .catch((cause) => setBase({ tree: [], albums: [], canView: false, problem: errorMessage(cause, 'Nie udało się wczytać Materiałów.') }));
  }, [companyId]);

  // Drzewo: na start rozwinięta marka posta (albo pierwsza).
  const tree = useMemo(() => base?.tree || [], [base]);
  useEffect(() => {
    if (expandedReady.current || !tree.length) return;
    expandedReady.current = true;
    const own = tree.find((brand) => brand.companyId.toLowerCase() === companyId.toLowerCase()) || tree[0];
    setExpanded(new Set([brandKey(own.companyId)]));
  }, [tree, companyId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const openPlace = useCallback((next: Place) => {
    setPlace(next);
    setAlbum(null);
    setQuery('');
    setPhotos([]);
    setHasMore(false);
    if (!next.companyId) return;
    const brand = tree.find((item) => item.companyId === next.companyId);
    setExpanded((current) => {
      const open = new Set(current);
      open.add(brandKey(next.companyId!));
      for (const folder of folderPath(brand, next.folderId)) open.add(folder.id);
      return open;
    });
  }, [tree]);

  const loadPhotos = useCallback((offset: number) => {
    const params: Record<string, string | number | null> = { company: companyId, q: query.trim(), offset };
    if (place?.companyId) {
      if (place.folderId) params.folder = place.folderId;
      else params.materialCompany = place.companyId;
    } else if (!place) {
      params.album = album;
    }
    return socialGet<PhotosReply>('materialPhotos', params);
  }, [companyId, album, place, query]);

  useEffect(() => {
    if (!base?.canView) return;
    // Lista marek bez wyszukiwania — same kafelki marek.
    if (place && !place.companyId && !query) { setPhotos([]); setHasMore(false); setProblem(''); return; }
    let active = true;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const data = await loadPhotos(0);
        if (!active) return;
        setPhotos(data.photos);
        setHasMore(data.hasMore);
        setProblem(data.problem || (data.photos.length || (place?.companyId && !query) ? '' : 'Brak zdjęć (JPEG, PNG, WebP).'));
      } catch (cause) {
        if (active) { setPhotos([]); setProblem(errorMessage(cause, 'Nie udało się pobrać zdjęć.')); }
      } finally {
        if (active) setLoading(false);
      }
    }, query ? 300 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [base?.canView, place, query, loadPhotos]);

  const loadMore = async () => {
    setLoading(true);
    try {
      const data = await loadPhotos(photos.length);
      setPhotos((current) => [...current, ...data.photos.filter((photo) => !current.some((item) => item.id === photo.id))]);
      setHasMore(data.hasMore);
    } catch (cause) {
      showSnackbar(errorMessage(cause, 'Nie udało się pobrać zdjęć.'), 'error');
    } finally {
      setLoading(false);
    }
  };

  const toggle = (photo: MaterialPhoto) => setSelected((current) => {
    if (current.some((item) => item.id === photo.id)) return current.filter((item) => item.id !== photo.id);
    return single ? [photo] : [...current, photo].slice(0, 40);
  });

  const confirm = async () => {
    if (!selected.length) return;
    const assets: SocialAsset[] = [];
    let added = 0;
    let existing = 0;
    const errors: string[] = [];
    for (const [index, photo] of selected.entries()) {
      showLoader(single ? 'Dodaję zdjęcie z Materiałów' : `Dodaję zdjęcia z Materiałów (${index + 1}/${selected.length})`,
        'Kopiowanie i analiza zdjęcia — wymiary, miniatura i propozycje kadrów.');
      try {
        if (photo.assetId) {
          const detail = await socialGet<SocialAssetDetail>('asset', { id: photo.assetId });
          assets.push(detail.asset);
          existing += 1;
        } else {
          const detail = await socialPost<SocialAssetDetail>('assetImport', { companyId, materialFileId: photo.id });
          assets.push(detail.asset);
          if (detail.duplicateOf) existing += 1; else added += 1;
        }
      } catch (cause) {
        errors.push(`${photo.name}: ${errorMessage(cause, 'nie udało się dodać')}`);
      }
    }
    hideLoader();
    if (errors.length) showSnackbar(errors.slice(0, 3).join(' · '), 'error');
    if (!assets.length) return;
    if (!single) {
      const parts = [added ? `Dodano do biblioteki: ${added}` : '', existing ? `już w bibliotece: ${existing}` : ''].filter(Boolean);
      showSnackbar(parts.join(', '), 'success');
    }
    onDone(assets);
  };

  const albums = base?.albums || [];
  const currentAlbum = albums.find((item) => item.id === album) || null;
  const placeBrand = place?.companyId ? tree.find((item) => item.companyId === place.companyId) || null : null;
  const placePath = folderPath(placeBrand, place?.folderId ?? null);
  const currentFolder = placePath[placePath.length - 1] || null;
  const placeholder = currentFolder ? `Szukaj w folderze „${currentFolder.name}” i podfolderach`
    : placeBrand ? `Szukaj w Materiałach marki ${placeBrand.companyName}`
      : currentAlbum ? `Szukaj w albumie „${currentAlbum.name}”` : 'Szukaj w Materiałach po nazwie pliku';
  // Kafelki: marki (lista marek) albo podfoldery oglądanego folderu; przy wyszukiwaniu — same zdjęcia.
  const folderTiles: Array<{ key: string; name: string; count: number; cover: string | null; Icon: LucideIcon; open: Place }> =
    !place || query ? []
      : !place.companyId
        ? tree.map((brand) => ({
          key: brandKey(brand.companyId), name: brand.companyName, count: brand.total, cover: brand.coverUrl, Icon: Building2,
          open: { companyId: brand.companyId, folderId: null },
        }))
        : (placeBrand?.folders || []).filter((folder) => folder.parentId === place.folderId).map((folder) => ({
          key: folder.id, name: folder.name, count: folder.total, cover: folder.coverUrl, Icon: iconOf(folder.systemKey),
          open: { companyId: placeBrand!.companyId, folderId: folder.id },
        }));
  const selectedIds = useMemo(() => new Set(selected.map((item) => item.id)), [selected]);
  const folderEmpty = Boolean(place?.companyId) && !query && !loading && !problem && !photos.length && !folderTiles.length;

  const toggleExpanded = (key: string) => setExpanded((current) => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  /** Wiersz drzewa: strzałka rozwijania, ikona, nazwa, liczba zdjęć (z podfolderami). */
  const treeRow = (row: { key: string; level: number; name: string; Icon: LucideIcon; count: number; hasChildren: boolean; target: Place }) => {
    const active = !album && place?.companyId === row.target.companyId && place?.folderId === row.target.folderId;
    const open = expanded.has(row.key);
    return (
      <div key={row.key} style={{ paddingLeft: row.level * 12 }}
        className={`flex items-center gap-1 rounded-lg pr-2 text-sm ${active ? 'bg-[#d3bb73]/15 text-[#d3bb73]' : 'text-[#e5e4e2]/75 hover:bg-[#e5e4e2]/5'}`}>
        {row.hasChildren ? (
          <button type="button" onClick={() => toggleExpanded(row.key)} aria-label={open ? `Zwiń ${row.name}` : `Rozwiń ${row.name}`} aria-expanded={open}
            className="rounded p-1 text-[#e5e4e2]/45 hover:text-[#e5e4e2]">
            {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>
        ) : <span className="w-[22px] shrink-0" />}
        <button type="button" onClick={() => openPlace(row.target)} title={row.name} className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left">
          <row.Icon className={`h-4 w-4 shrink-0 ${active ? '' : 'text-[#d3bb73]/80'}`} />
          <span className="min-w-0 flex-1 truncate">{row.name}</span>
          <span className={`shrink-0 text-[11px] ${row.count ? 'text-[#e5e4e2]/40' : 'text-[#e5e4e2]/20'}`}>{row.count}</span>
        </button>
      </div>
    );
  };

  /** Foldery marki widoczne w drzewie (rozwinięte gałęzie), w kolejności Materiałów. */
  const brandRows = (brand: PhotoBrand) => {
    const rows: Array<ReturnType<typeof treeRow>> = [];
    const visit = (parentId: string | null, level: number) => {
      for (const folder of brand.folders.filter((item) => item.parentId === parentId)) {
        const hasChildren = brand.folders.some((item) => item.parentId === folder.id);
        rows.push(treeRow({
          key: folder.id, level, name: folder.name, Icon: iconOf(folder.systemKey), count: folder.total, hasChildren,
          target: { companyId: brand.companyId, folderId: folder.id },
        }));
        if (hasChildren && expanded.has(folder.id)) visit(folder.id, level + 1);
      }
    };
    visit(null, 1);
    return rows;
  };

  const blocked = Boolean(base && !base.canView);
  return (
    <OverlayPortal>
      <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-3 backdrop-blur-sm sm:p-6" role="dialog" aria-modal="true"
        aria-label="Zdjęcia z Materiałów" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
        <div className={`relative flex w-full flex-col overflow-hidden rounded-2xl border border-[#d3bb73]/15 bg-[#1c1f33] text-[#e5e4e2] shadow-2xl ${blocked ? 'max-w-lg' : 'h-full max-h-[920px] max-w-[1500px]'}`}>
          <header className="flex items-center gap-3 border-b border-[#d3bb73]/10 px-5 py-4">
            <h2 className="mr-auto text-xl font-light">{single ? 'Zdjęcie z Materiałów' : 'Zdjęcia z Materiałów'}</h2>
            <button type="button" onClick={onClose} aria-label="Zamknij" className="rounded-lg p-2 text-[#e5e4e2]/60 hover:bg-[#e5e4e2]/5 hover:text-[#e5e4e2]"><X className="h-5 w-5" /></button>
          </header>

          {blocked ? (
            // Brak dostępu albo błąd — okno na wysokość komunikatu.
            <>
              <p className="px-5 py-6 text-sm text-[#e5e4e2]/60">{base?.problem}</p>
              <footer className="flex justify-end border-t border-[#d3bb73]/10 px-5 py-3">
                <button type="button" className={secondaryButton} onClick={onClose}>Zamknij</button>
              </footer>
            </>
          ) : (
            <>
              <div className="flex min-h-0 flex-1">
                <aside className="hidden w-64 shrink-0 space-y-1 overflow-y-auto border-r border-[#d3bb73]/10 p-3 md:block">
                  <button type="button" onClick={() => { setAlbum(null); setPlace(null); setQuery(''); }}
                    className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm ${!album && !place ? 'bg-[#d3bb73]/15 text-[#d3bb73]' : 'text-[#e5e4e2]/75 hover:bg-[#e5e4e2]/5'}`}>
                    <Images className="h-4 w-4 shrink-0" /><span className="truncate">Wszystkie zdjęcia</span>
                  </button>
                  {albums.length > 0 && <div className="px-2 pb-1 pt-3 text-[11px] uppercase tracking-wide text-[#e5e4e2]/40">Albumy</div>}
                  {albums.map((item) => (
                    <button key={item.id} type="button" onClick={() => { setAlbum(item.id); setPlace(null); setQuery(''); }}
                      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm ${album === item.id ? 'bg-[#d3bb73]/15 text-[#d3bb73]' : 'text-[#e5e4e2]/75 hover:bg-[#e5e4e2]/5'}`}>
                      {item.thumbnailUrl ? <img src={item.thumbnailUrl} alt="" className="h-8 w-8 shrink-0 rounded object-cover" />
                        : <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-[#0f1119]"><Library className="h-4 w-4 text-[#d3bb73]/40" /></span>}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{item.name}</span>
                        <span className="block truncate text-[11px] text-[#e5e4e2]/40">{item.count} zdj.{albums.some((other) => other.companyId !== item.companyId) ? ` · ${item.companyName}` : ''}</span>
                      </span>
                    </button>
                  ))}
                  {tree.length > 0 && (
                    <>
                      <button type="button" onClick={() => openPlace({ companyId: null, folderId: null })} title="Materiały — marki i foldery"
                        className={`flex w-full items-center gap-1.5 rounded px-2 pb-1 pt-4 text-left text-[11px] uppercase tracking-wide ${place && !place.companyId ? 'text-[#d3bb73]' : 'text-[#e5e4e2]/40 hover:text-[#e5e4e2]/70'}`}>
                        <FolderTree className="h-3.5 w-3.5" />Materiały
                      </button>
                      {tree.map((brand) => (
                        <Fragment key={brand.companyId}>
                          {treeRow({
                            key: brandKey(brand.companyId), level: 0, name: brand.companyName, Icon: Building2, count: brand.total,
                            hasChildren: brand.folders.length > 0, target: { companyId: brand.companyId, folderId: null },
                          })}
                          {expanded.has(brandKey(brand.companyId)) && brandRows(brand)}
                        </Fragment>
                      ))}
                    </>
                  )}
                </aside>

                <section className="flex min-w-0 flex-1 flex-col">
                  <div className="flex flex-wrap items-center gap-2 px-5 pb-3 pt-4">
                    <label className="relative min-w-[220px] flex-1">
                      <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[#e5e4e2]/40" />
                      <input value={query} onChange={(event) => setQuery(event.target.value)} className={`${inputClass} pl-8`} placeholder={placeholder} />
                    </label>
                  </div>
                  {(albums.length > 0 || tree.length > 0) && (
                    <div className="flex gap-1.5 overflow-x-auto px-5 pb-2 md:hidden">
                      <button type="button" onClick={() => { setAlbum(null); setPlace(null); }} className={`shrink-0 rounded-full border px-3 py-1 text-xs ${!album && !place ? 'border-[#d3bb73] text-[#d3bb73]' : 'border-[#d3bb73]/20 text-[#e5e4e2]/70'}`}>Wszystkie</button>
                      {tree.length > 0 && (
                        <button type="button" onClick={() => openPlace({ companyId: null, folderId: null })} className={`shrink-0 rounded-full border px-3 py-1 text-xs ${place ? 'border-[#d3bb73] text-[#d3bb73]' : 'border-[#d3bb73]/20 text-[#e5e4e2]/70'}`}>Materiały</button>
                      )}
                      {albums.map((item) => (
                        <button key={item.id} type="button" onClick={() => { setAlbum(item.id); setPlace(null); }} className={`shrink-0 rounded-full border px-3 py-1 text-xs ${album === item.id ? 'border-[#d3bb73] text-[#d3bb73]' : 'border-[#d3bb73]/20 text-[#e5e4e2]/70'}`}>{item.name}</button>
                      ))}
                    </div>
                  )}
                  {place && (
                    <nav className="flex flex-wrap items-center gap-1 px-5 pb-2 text-sm" aria-label="Ścieżka w Materiałach">
                      <button type="button" onClick={() => openPlace({ companyId: null, folderId: null })}
                        className={`inline-flex items-center gap-1 ${placeBrand ? 'text-[#d3bb73] hover:underline' : 'text-[#e5e4e2]'}`}>
                        <FolderTree className="h-3.5 w-3.5" />Materiały
                      </button>
                      {placeBrand && (
                        <span className="inline-flex items-center gap-1">
                          <ChevronRight className="h-3.5 w-3.5 text-[#e5e4e2]/30" />
                          <button type="button" onClick={() => openPlace({ companyId: placeBrand.companyId, folderId: null })}
                            className={placePath.length ? 'text-[#d3bb73] hover:underline' : 'text-[#e5e4e2]'}>{placeBrand.companyName}</button>
                        </span>
                      )}
                      {placeBrand && placePath.map((folder, index) => (
                        <span key={folder.id} className="inline-flex items-center gap-1">
                          <ChevronRight className="h-3.5 w-3.5 text-[#e5e4e2]/30" />
                          <button type="button" onClick={() => openPlace({ companyId: placeBrand.companyId, folderId: folder.id })}
                            className={index < placePath.length - 1 ? 'text-[#d3bb73] hover:underline' : 'text-[#e5e4e2]'}>{folder.name}</button>
                        </span>
                      ))}
                      {(currentFolder || placeBrand) && <span className="ml-1 text-xs text-[#e5e4e2]/40">· {photoCount((currentFolder || placeBrand)!.total)}</span>}
                    </nav>
                  )}

                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4">
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-2.5">
                      {folderTiles.map((item) => (
                        <button key={item.key} type="button" onClick={() => openPlace(item.open)} title={item.name}
                          className={`${cardClass} group relative aspect-[4/3] overflow-hidden text-left hover:border-[#d3bb73]/40`}>
                          {item.cover
                            ? <img src={item.cover} alt="" className="h-full w-full object-cover opacity-45 transition-opacity group-hover:opacity-60" draggable={false} loading="lazy" />
                            : <span className="flex h-full w-full items-center justify-center bg-[#0f1119]"><item.Icon className="h-10 w-10 text-[#d3bb73]/30" strokeWidth={1.3} /></span>}
                          <span className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-black/85 to-black/0 px-2.5 pb-2 pt-6">
                            <item.Icon className="h-4 w-4 shrink-0 text-[#d3bb73]" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm text-white">{item.name}</span>
                              <span className="block text-[11px] text-white/60">{photoCount(item.count)}</span>
                            </span>
                          </span>
                        </button>
                      ))}
                      {photos.map((photo) => {
                        const active = selectedIds.has(photo.id);
                        return (
                          <button key={photo.id} type="button" onClick={() => toggle(photo)} title={photo.name}
                            className={`${cardClass} group relative aspect-[4/3] overflow-hidden text-left ${active ? 'ring-2 ring-[#d3bb73]' : 'hover:border-[#d3bb73]/40'}`}>
                            {photo.thumbnailUrl ? <img src={photo.thumbnailUrl} alt="" className="h-full w-full object-cover" draggable={false} loading="lazy" />
                              : <span className="flex h-full w-full items-center justify-center"><Images className="h-6 w-6 text-[#d3bb73]/30" /></span>}
                            {photo.assetId && <span className="absolute left-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-white/85">W bibliotece</span>}
                            <span className="absolute inset-x-0 bottom-0 truncate bg-black/55 px-2 py-1 text-[11px] text-white/85 opacity-0 transition-opacity group-hover:opacity-100">{photo.name}</span>
                            {active && <span className="absolute right-1.5 top-1.5 rounded-full bg-[#d3bb73] p-0.5 text-[#1c1f33]"><Check className="h-4 w-4" /></span>}
                          </button>
                        );
                      })}
                    </div>
                    {folderEmpty && <p className="mt-4 text-sm text-[#e5e4e2]/50">W tym folderze nie ma zdjęć (JPEG, PNG, WebP).</p>}
                    {hasMore && (
                      <div className="mt-4 flex justify-center"><button type="button" className={secondaryButton} disabled={loading} onClick={() => void loadMore()}>Wczytaj więcej</button></div>
                    )}
                    {(loading || problem || !base) && (
                      <p className="mt-4 flex items-center gap-2 text-sm text-[#e5e4e2]/50">
                        {loading || !base ? <><Loader2 className="h-4 w-4 animate-spin text-[#d3bb73]" />Wczytuję…</> : problem}
                      </p>
                    )}
                  </div>
                </section>
              </div>

              <footer className="flex flex-wrap items-center gap-3 border-t border-[#d3bb73]/10 px-5 py-3">
                <p className="mr-auto text-xs text-[#e5e4e2]/45">
                  Zdjęcie trafi do biblioteki z odnośnikiem do pliku w Materiałach; zgoda klienta — z eventu pliku.
                </p>
                {selected.length > 0 && !single && (
                  <button type="button" className="text-xs text-[#e5e4e2]/50 hover:text-[#e5e4e2]" onClick={() => setSelected([])}>Wyczyść zaznaczenie</button>
                )}
                <button type="button" className={secondaryButton} onClick={onClose}>Anuluj</button>
                <button type="button" className={primaryButton} disabled={!selected.length} onClick={() => void confirm()}>
                  {single ? 'Wybierz' : `Dodaj do biblioteki (${selected.length})`}
                </button>
              </footer>
            </>
          )}
        </div>
      </div>
    </OverlayPortal>
  );
}
