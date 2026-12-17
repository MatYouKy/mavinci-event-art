import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, FlatList, Image, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors, spacing, borderRadius, typography } from '../../theme';
import { socialErrorMessage, socialGet, socialPost, type SocialAssetItem } from '../../lib/socialApi';
import { materialUrl } from '../../lib/materialsApi';
import ImageGalleryViewer from '../ImageViewer/ImageGalleryViewer';

/*
 * „Z Materiałów” (u501) — zdjęcia z Materiałów do biblioteki social media marki, jak w CRM i na Macu: wszystkie zdjęcia
 * (najnowsze), albumy, marki i foldery Materiałów, wyszukiwanie po nazwie pliku. Zaznaczone zdjęcia serwer kopiuje do biblioteki
 * (kadry, zgoda klienta z eventu pliku, odnośnik do pliku w Materiałach); zdjęcie, które już jest w bibliotece, ma znacznik
 * „W bibliotece” i nie kopiuje się drugi raz. `single` — wybór jednego zdjęcia do szybkiego posta.
 * Przytrzymanie zdjęcia (u507) — podgląd na całym ekranie (galeria z powiększaniem, zdjęcie w pełnej jakości z Materiałów),
 * z niego zaznaczenie albo — przy jednym zdjęciu — wybór. Ładowanie na tym samym ekranie, nie w osobnym oknie: zamknięcie
 * dwóch okien naraz (ładowanie i wybór) zostawiało na iPhonie czarny ekran.
 */

/** Okno podglądu musi się zamknąć, zanim zamknie się wybór (iOS nie zamyka dwóch okien naraz). */
const AFTER_VIEWER_MS = 500;

type PhotoFolder = { id: string; parentId: string | null; name: string; total: number; coverUrl: string | null };
type PhotoBrand = { companyId: string; companyName: string; total: number; coverUrl: string | null; folders: PhotoFolder[] };
type AlbumOption = { id: string; companyName: string; name: string; count: number; thumbnailUrl: string | null };
type MaterialsReply = { tree: PhotoBrand[]; albums: AlbumOption[]; canView: boolean; problem: string };
type MaterialPhoto = { id: string; name: string; thumbnailUrl: string | null; assetId: string | null };
type PhotosReply = { photos: MaterialPhoto[]; hasMore: boolean; problem: string };
type AssetReply = { asset?: SocialAssetItem; duplicateOf?: string };
/** Widok: wszystkie zdjęcia, album, lista marek (`companyId` null) albo folder marki (`folderId` null — główny folder). */
type Scope = { kind: 'all' } | { kind: 'album'; id: string; name: string } | { kind: 'place'; companyId: string | null; folderId: string | null };
type Tile = { key: string; name: string; count: number; cover: string | null; open: Scope } | { key: string; photo: MaterialPhoto };

const ALL: Scope = { kind: 'all' };

export default function SocialMaterialsModal({ visible, companyId, single, onClose, onDone }: {
  visible: boolean;
  companyId: string | null;
  single: boolean;
  onClose: () => void;
  /** Zdjęcia w bibliotece (dodane teraz albo już wcześniej). */
  onDone: (assets: SocialAssetItem[]) => void;
}) {
  const [base, setBase] = useState<MaterialsReply | null>(null);
  const [view, setView] = useState<Scope>(ALL);
  const [query, setQuery] = useState('');
  const [photos, setPhotos] = useState<MaterialPhoto[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [problem, setProblem] = useState('');
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<MaterialPhoto[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  /** Podgląd na całym ekranie: numer zdjęcia na liście i adresy zdjęć w pełnej jakości (pobrane przy oglądaniu). */
  const [viewer, setViewer] = useState<number | null>(null);
  const [full, setFull] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!visible) return;
    setBase(null);
    setView(ALL);
    setQuery('');
    setSelected([]);
    if (!companyId) { setBase({ tree: [], albums: [], canView: false, problem: 'Wybierz markę.' }); return; }
    socialGet<MaterialsReply>('materials', { company: companyId })
      .then(setBase)
      .catch((cause) => setBase({ tree: [], albums: [], canView: false, problem: socialErrorMessage(cause, 'Nie udało się wczytać Materiałów.') }));
  }, [visible, companyId]);

  const params = useCallback((offset: number): Record<string, string | null> => {
    const result: Record<string, string | null> = { company: companyId, q: query.trim(), offset: String(offset) };
    if (view.kind === 'album') result.album = view.id;
    if (view.kind === 'place' && view.companyId) {
      if (view.folderId) result.folder = view.folderId; else result.materialCompany = view.companyId;
    }
    return result;
  }, [companyId, query, view]);

  useEffect(() => {
    if (!visible || !base?.canView || !companyId) return;
    // Lista marek bez wyszukiwania — same kafelki marek.
    if (view.kind === 'place' && !view.companyId && !query.trim()) { setPhotos([]); setHasMore(false); setProblem(''); return; }
    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const reply = await socialGet<PhotosReply>('materialPhotos', params(0));
        if (!active) return;
        setPhotos(reply.photos);
        setHasMore(reply.hasMore);
        const folderView = view.kind === 'place' && Boolean(view.companyId) && !query.trim();
        setProblem(reply.problem || (reply.photos.length || folderView ? '' : 'Brak zdjęć (JPEG, PNG, WebP).'));
      } catch (cause) {
        if (active) { setPhotos([]); setProblem(socialErrorMessage(cause, 'Nie udało się pobrać zdjęć.')); }
      } finally {
        if (active) setLoading(false);
      }
    }, query.trim() ? 300 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [visible, base?.canView, companyId, view, query, params]);

  const loadMore = async () => {
    setLoading(true);
    try {
      const reply = await socialGet<PhotosReply>('materialPhotos', params(photos.length));
      setPhotos((current) => [...current, ...reply.photos.filter((photo) => !current.some((item) => item.id === photo.id))]);
      setHasMore(reply.hasMore);
    } catch (cause) {
      Alert.alert('Materiały', socialErrorMessage(cause, 'Nie udało się pobrać zdjęć.'));
    } finally {
      setLoading(false);
    }
  };

  const tree = useMemo(() => base?.tree || [], [base]);
  const brand = view.kind === 'place' && view.companyId ? tree.find((item) => item.companyId === view.companyId) || null : null;
  const folder = brand && view.kind === 'place' && view.folderId ? brand.folders.find((item) => item.id === view.folderId) || null : null;

  const tiles: Tile[] = useMemo(() => {
    const folders: Tile[] = [];
    if (view.kind === 'place' && !query.trim()) {
      if (!view.companyId) {
        for (const item of tree) {
          folders.push({ key: `company:${item.companyId}`, name: item.companyName, count: item.total, cover: item.coverUrl, open: { kind: 'place', companyId: item.companyId, folderId: null } });
        }
      } else if (brand) {
        for (const item of brand.folders.filter((entry) => entry.parentId === view.folderId)) {
          folders.push({ key: item.id, name: item.name, count: item.total, cover: item.coverUrl, open: { kind: 'place', companyId: brand.companyId, folderId: item.id } });
        }
      }
    }
    return [...folders, ...photos.map((photo): Tile => ({ key: photo.id, photo }))];
  }, [view, query, tree, brand, photos]);

  /** Poziom wyżej: folder → folder nadrzędny → marka → lista marek. */
  const back = () => {
    if (view.kind !== 'place' || !view.companyId) return;
    if (folder) setView({ kind: 'place', companyId: view.companyId, folderId: folder.parentId });
    else setView({ kind: 'place', companyId: null, folderId: null });
  };

  const toggle = (photo: MaterialPhoto) => setSelected((current) => {
    if (current.some((item) => item.id === photo.id)) return current.filter((item) => item.id !== photo.id);
    return single ? [photo] : [...current, photo].slice(0, 40);
  });

  /** Zdjęcia do podglądu (z miniaturą); zdjęcie w pełnej jakości — miniatura od razu, plik z Materiałów, gdy się wczyta. */
  const viewable = useMemo(() => photos.filter((photo) => photo.thumbnailUrl), [photos]);
  const loadFull = (index: number) => {
    const photo = viewable[index];
    if (!photo || full[photo.id]) return;
    materialUrl('material', photo.id)
      .then(({ url }) => setFull((current) => ({ ...current, [photo.id]: url })))
      .catch(() => undefined);
  };
  const openViewer = (photo: MaterialPhoto) => {
    const index = viewable.findIndex((item) => item.id === photo.id);
    if (index < 0) return;
    setViewer(index);
    loadFull(index);
  };

  const confirm = async (chosen: MaterialPhoto[] = selected) => {
    if (!companyId || !chosen.length) return;
    const assets: SocialAssetItem[] = [];
    let added = 0;
    let existing = 0;
    const errors: string[] = [];
    for (const [index, photo] of chosen.entries()) {
      setBusy(chosen.length > 1 ? `Dodaję zdjęcia z Materiałów (${index + 1}/${chosen.length})` : 'Dodaję zdjęcie z Materiałów');
      try {
        const reply = photo.assetId
          ? await socialGet<AssetReply>('asset', { id: photo.assetId })
          : await socialPost<AssetReply>('assetImport', { companyId, materialFileId: photo.id });
        if (reply.asset) {
          assets.push(reply.asset);
          if (photo.assetId || reply.duplicateOf) existing += 1; else added += 1;
        }
      } catch (cause) {
        errors.push(`${photo.name}: ${socialErrorMessage(cause, 'nie udało się dodać')}`);
      }
    }
    setBusy(null);
    if (!assets.length) {
      if (errors.length) Alert.alert('Materiały', errors.slice(0, 3).join('\n'));
      return;
    }
    onDone(assets);
    // Podsumowanie po zamknięciu okna wyboru (komunikat nad zamykanym oknem też blokował ekran).
    const summary = [
      !single && added ? `Dodano do biblioteki: ${added}` : '', !single && existing ? `już w bibliotece: ${existing}` : '', ...errors.slice(0, 3),
    ].filter(Boolean).join('\n');
    if (summary) setTimeout(() => Alert.alert(errors.length ? 'Materiały' : 'Biblioteka', summary), AFTER_VIEWER_MS);
  };

  /** Wybór z podglądu: najpierw zamknięcie podglądu, potem dodanie zdjęcia i zamknięcie okna wyboru. */
  const chooseFromViewer = (photo: MaterialPhoto) => {
    setSelected([photo]);
    setViewer(null);
    setTimeout(() => void confirm([photo]), AFTER_VIEWER_MS);
  };

  const chip = (key: string, label: string, active: boolean, onPress: () => void) => (
    <TouchableOpacity key={key} style={[styles.chip, active && styles.chipActive]} onPress={onPress}>
      <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
  const placeActive = view.kind === 'place';
  const placeholder = folder ? `Szukaj w „${folder.name}”` : brand ? `Szukaj w marce ${brand.companyName}` : view.kind === 'album' ? `Szukaj w „${view.name}”` : 'Szukaj po nazwie pliku';

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.container, { paddingTop: Platform.OS === 'ios' ? 50 : spacing.md }]}>
        <View style={styles.header}>
          <Text style={styles.title}>{single ? 'Zdjęcie z Materiałów' : 'Zdjęcia z Materiałów'}</Text>
          <TouchableOpacity onPress={onClose} accessibilityLabel="Zamknij"><Feather name="x" size={22} color={colors.text.primary} /></TouchableOpacity>
        </View>
        {!base ? <ActivityIndicator color={colors.primary.gold} style={{ marginTop: spacing.lg }} /> : !base.canView ? (
          <Text style={[styles.muted, { padding: spacing.md }]}>{base.problem}</Text>
        ) : (
          <>
            <TextInput style={styles.input} value={query} onChangeText={setQuery} placeholder={placeholder} placeholderTextColor={colors.text.tertiary} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsBar} contentContainerStyle={styles.chips}>
              {chip('all', 'Wszystkie', view.kind === 'all', () => setView(ALL))}
              {tree.length > 0 && chip('place', 'Materiały', placeActive, () => setView({ kind: 'place', companyId: null, folderId: null }))}
              {(base.albums || []).map((item) => chip(item.id, `${item.name} (${item.count})`, view.kind === 'album' && view.id === item.id,
                () => setView({ kind: 'album', id: item.id, name: item.name })))}
            </ScrollView>
            {brand && (
              <TouchableOpacity style={styles.path} onPress={back}>
                <Feather name="chevron-left" size={16} color={colors.primary.gold} />
                <Text style={styles.pathText} numberOfLines={1}>{[brand.companyName, folder?.name].filter(Boolean).join(' / ')}</Text>
              </TouchableOpacity>
            )}
            <FlatList data={tiles} numColumns={3} keyExtractor={(item) => item.key} contentContainerStyle={{ padding: spacing.sm, paddingBottom: spacing.xxl }}
              onEndReached={() => { if (hasMore && !loading) void loadMore(); }}
              ListFooterComponent={loading ? <ActivityIndicator color={colors.primary.gold} style={{ margin: spacing.md }} />
                : problem ? <Text style={[styles.muted, { padding: spacing.md, textAlign: 'center' }]}>{problem}</Text> : null}
              renderItem={({ item }) => {
                if ('photo' in item) {
                  const active = selected.some((entry) => entry.id === item.photo.id);
                  return (
                    <TouchableOpacity style={styles.cell} onPress={() => toggle(item.photo)} onLongPress={() => openViewer(item.photo)} delayLongPress={300}
                      accessibilityLabel={item.photo.name} accessibilityHint="Przytrzymaj, aby zobaczyć na całym ekranie">
                      {item.photo.thumbnailUrl ? <Image source={{ uri: item.photo.thumbnailUrl }} style={[styles.image, active && styles.imageActive]} />
                        : <View style={[styles.image, styles.empty, active && styles.imageActive]}><Feather name="image" size={20} color={colors.text.tertiary} /></View>}
                      {item.photo.assetId ? <View style={styles.badge}><Text style={styles.badgeText}>W bibliotece</Text></View> : null}
                      {active ? <View style={styles.check}><Feather name="check" size={14} color={colors.background.primary} /></View> : null}
                    </TouchableOpacity>
                  );
                }
                return (
                  <TouchableOpacity style={styles.cell} onPress={() => setView(item.open)} accessibilityLabel={item.name}>
                    {item.cover ? <Image source={{ uri: item.cover }} style={[styles.image, { opacity: 0.45 }]} />
                      : <View style={[styles.image, styles.empty]}><Feather name="folder" size={22} color={colors.primary.gold} /></View>}
                    <View style={styles.folderLabel}>
                      <Text style={styles.folderName} numberOfLines={1}>{item.name}</Text>
                      <Text style={styles.folderCount}>{item.count ? `${item.count} zdj.` : 'brak zdjęć'}</Text>
                    </View>
                  </TouchableOpacity>
                );
              }} />
            <View style={styles.footer}>
              <Text style={[styles.muted, { textAlign: 'center' }]}>Przytrzymaj zdjęcie — podgląd na całym ekranie.</Text>
              <TouchableOpacity style={[styles.primary, !selected.length && { opacity: 0.4 }]} disabled={!selected.length || busy !== null} onPress={() => void confirm()}>
                <Text style={styles.primaryText}>{single ? 'Wybierz' : `Dodaj do biblioteki (${selected.length})`}</Text>
              </TouchableOpacity>
            </View>
          </>
        )}
        {busy !== null && (
          <View style={styles.backdrop}><View style={styles.modalCard}><ActivityIndicator color={colors.primary.gold} size="large" /><Text style={styles.body}>{busy}…</Text></View></View>
        )}
      </View>
      <ImageGalleryViewer
        images={viewable.map((photo) => ({ uri: full[photo.id] || photo.thumbnailUrl || '', title: photo.name }))}
        index={viewer}
        onClose={() => setViewer(null)}
        onIndexChange={loadFull}
        footer={(index) => {
          const photo = viewable[index];
          if (!photo) return null;
          const active = selected.some((entry) => entry.id === photo.id);
          return (
            <TouchableOpacity style={styles.viewerButton} onPress={() => (single ? chooseFromViewer(photo) : toggle(photo))}>
              <Feather name={active ? 'check-circle' : 'circle'} size={18} color={colors.background.primary} />
              <Text style={styles.primaryText}>{single ? 'Wybierz to zdjęcie' : active ? 'Zaznaczone — odznacz' : 'Zaznacz'}</Text>
            </TouchableOpacity>
          );
        }}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background.primary },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: spacing.md },
  title: { color: colors.text.primary, fontSize: typography.fontSizes.lg, fontWeight: typography.fontWeights.medium },
  body: { color: colors.text.primary, fontSize: typography.fontSizes.sm },
  muted: { color: colors.text.tertiary, fontSize: typography.fontSizes.xs },
  input: { marginHorizontal: spacing.md, borderWidth: 1, borderColor: colors.border.hover, borderRadius: borderRadius.md, padding: spacing.sm, color: colors.text.primary, backgroundColor: colors.background.tertiary, fontSize: typography.fontSizes.sm },
  // Pasek filtrów nie kurczy się pod listą zdjęć (wcześniej przyciski były spłaszczone, bez widocznego tekstu).
  chipsBar: { flexGrow: 0, flexShrink: 0 },
  chips: { gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  chip: { paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: borderRadius.full, backgroundColor: colors.background.secondary, maxWidth: 220 },
  chipActive: { backgroundColor: 'rgba(211,187,115,0.18)' },
  chipText: { color: colors.text.secondary, fontSize: typography.fontSizes.xs },
  chipTextActive: { color: colors.primary.gold, fontWeight: typography.fontWeights.semibold },
  path: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: spacing.md, paddingBottom: spacing.xs },
  pathText: { color: colors.primary.gold, fontSize: typography.fontSizes.sm, flexShrink: 1 },
  cell: { width: '33.33%', padding: 3 },
  image: { width: '100%', aspectRatio: 1, borderRadius: borderRadius.sm },
  imageActive: { borderWidth: 3, borderColor: colors.primary.gold },
  empty: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background.tertiary },
  badge: { position: 'absolute', top: 7, left: 7, backgroundColor: 'rgba(0,0,0,0.65)', borderRadius: borderRadius.full, paddingHorizontal: 6, paddingVertical: 1 },
  badgeText: { color: colors.white, fontSize: 10 },
  check: { position: 'absolute', top: 7, right: 7, backgroundColor: colors.primary.gold, borderRadius: 10, padding: 2 },
  folderLabel: { position: 'absolute', left: 3, right: 3, bottom: 3, padding: 6, backgroundColor: 'rgba(0,0,0,0.55)', borderBottomLeftRadius: borderRadius.sm, borderBottomRightRadius: borderRadius.sm },
  folderName: { color: colors.white, fontSize: 12 },
  folderCount: { color: 'rgba(255,255,255,0.7)', fontSize: 10 },
  footer: { padding: spacing.md, paddingTop: spacing.sm, gap: spacing.sm, paddingBottom: Platform.OS === 'ios' ? spacing.xl : spacing.md, borderTopWidth: 1, borderTopColor: colors.border.default },
  primary: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary.gold, paddingVertical: spacing.md, borderRadius: borderRadius.md },
  primaryText: { color: colors.background.primary, fontWeight: typography.fontWeights.semibold, fontSize: typography.fontSizes.sm },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  viewerButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, backgroundColor: colors.primary.gold, paddingVertical: spacing.md, borderRadius: borderRadius.md },
  modalCard: { backgroundColor: colors.background.elevated, borderRadius: borderRadius.xl, padding: spacing.lg, alignItems: 'center', gap: spacing.sm },
});
