import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy';
import { WebView } from 'react-native-webview';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NoticeScope, Segmented, Sheet, SheetActions, SelectList, SmallButton, afterModal, kit, useNotice, type SelectOption } from '../../Inquiries/InquiryKit';
import { eventCardAction, eventCardQuery, eventCardTab } from '../../../lib/eventCardApi';
import { pickMaterialDocuments, pickMaterialMedia, type PickedMaterial } from '../../../lib/materialsApi';
import { supabase } from '../../../lib/supabase';
import { useContentWidth } from '../../../hooks/useTabletLayout';
import { colors, glow, spacing, tone } from '../../../theme';

/*
 * Pliki eventu w telefonie i na tablecie — 1:1 z eksploratorem plików w CRM (`EventFilesExplorer`) i na Macu (`EventFilesTab`),
 * przez to samo API serwera (`op=tab&tab=files`, czynności `tabAction` zakładki „files”): foldery z okruszkami, pliki
 * w folderze (nazwa albo najnowsze), miniatury zdjęć, podgląd, „Dodaj” — zdjęcie lub film z aparatu, z galerii albo pliki
 * z urządzenia (iCloud, dysk telefonu…; plik idzie prosto do magazynu przez podpisany adres, potem wpis w `event_files`),
 * nowy folder (z blokadą nazw dokumentacji handlowej), zmiana nazwy, przeniesienie do folderu, usuwanie do kosza (30 dni),
 * zaznaczanie wielu plików (przytrzymanie). Czynności według tych samych reguł co baza (RLS): foldery i pliki w folderach —
 * osoby z dostępem do treści prywatnych eventu (`can_view_private_event_content`), pliki operacyjne w katalogu głównym —
 * także ekipa z edycją plików (`can_edit_operational_event_files`). Bez serwera CRM — dotychczasowa lista do odczytu.
 */

export interface EventFile {
  id: string;
  name: string;
  original_name: string;
  file_path: string;
  file_size: number | null;
  mime_type: string | null;
  document_type: string | null;
  folder_id: string | null;
  folder?: { name: string } | null;
  /** Ścieżka folderu („Dokumenty / Agenda”) z folderów widocznych dla osoby. */
  folder_path?: string | null;
  created_at: string;
  uploaded_by_employee: { name: string; surname: string } | null;
}

export type EventFolderRow = { id: string; name: string | null; parent_folder_id: string | null };

/**
 * Ścieżki folderów plików. Baza zwraca tylko foldery w zakresie osoby (foldery dokumentacji — oferty, umowy,
 * faktury, kalkulacje — tylko obszarowi handlowemu), więc folder nadrzędny może nie przyjść albo już nie istnieć:
 * ścieżka kończy się wtedy na ostatnim widocznym folderze, a plik bez widocznego folderu trafia do „Pozostałe”.
 */
export function withEventFolderPaths(files: EventFile[], folders: EventFolderRow[]): EventFile[] {
  const byId = new Map<string, EventFolderRow>();
  for (const folder of folders) if (folder?.id) byId.set(folder.id, folder);
  const cache = new Map<string, string | null>();
  const pathOf = (folderId: string): string | null => {
    if (cache.has(folderId)) return cache.get(folderId) ?? null;
    const names: string[] = [];
    const seen = new Set<string>();
    let current: string | null = folderId;
    // Ochrona przed pętlą i zbyt głębokim drzewem (jak w bazie: 20 poziomów).
    while (current && !seen.has(current) && seen.size < 20) {
      seen.add(current);
      const folder = byId.get(current);
      if (!folder) break;
      const name = folder.name?.trim();
      if (name) names.unshift(name);
      current = folder.parent_folder_id;
    }
    const path = names.length ? names.join(' / ') : null;
    cache.set(folderId, path);
    return path;
  };
  return files.map((file) => ({
    ...file,
    folder_path: file.folder_id ? pathOf(file.folder_id) ?? file.folder?.name?.trim() ?? null : null,
  }));
}

type Folder = { id: string; name: string; parentId: string | null; createdAt: string | null };
type StoredFile = { id: string; name: string; originalName: string; size: number; mime: string; folderId: string | null; createdAt: string | null };
type FilesData = { canViewCommercialDocs: boolean; folders: Folder[]; files: StoredFile[] };
type Rights = { full: boolean; operational: boolean };
type NamePrompt = { mode: 'folder' | 'rename-folder' | 'rename-file'; id: string | null; parentId: string | null; name: string };
type Sort = 'name' | 'newest';

const SORT_OPTIONS: ReadonlyArray<{ id: Sort; label: string }> = [{ id: 'name', label: 'Nazwa' }, { id: 'newest', label: 'Najnowsze' }];

const iconFor = (mime: string, name: string): React.ComponentProps<typeof Feather>['name'] => {
  const lower = name.toLowerCase();
  if (mime.includes('pdf') || lower.endsWith('.pdf')) return 'file-text';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'music';
  if (mime.includes('spreadsheet') || mime.includes('excel') || /\.(xlsx?|csv|numbers)$/.test(lower)) return 'grid';
  return 'file';
};
const sizeLabel = (bytes: number) => {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};
const dateLabel = (value: string | null) => {
  const time = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(time) ? new Date(time).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
};
const filesLabel = (count: number) => {
  if (count === 1) return '1 plik';
  const ones = count % 10;
  const tens = count % 100;
  return ones >= 2 && ones <= 4 && (tens < 12 || tens > 14) ? `${count} pliki` : `${count} plików`;
};

export function FilesTab({
  eventId,
  files: legacyFiles,
  refreshKey,
  onChanged,
}: {
  eventId: string;
  /** Pliki wczytane przez ekran eventu — lista do odczytu, gdy serwer CRM jest niedostępny. */
  files: EventFile[];
  refreshKey?: number;
  /** Po zmianie plików — odświeżenie licznika w zakładce. */
  onChanged?: () => void;
}) {
  const [state, setState] = useState<{ eventId: string; data: FilesData } | null>(null);
  const [failed, setFailed] = useState(false);
  const [rights, setRights] = useState<{ eventId: string; value: Rights } | null>(null);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>('name');
  const [selected, setSelected] = useState<string[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [menuFile, setMenuFile] = useState<StoredFile | null>(null);
  const [menuFolder, setMenuFolder] = useState<Folder | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [prompt, setPrompt] = useState<NamePrompt | null>(null);
  const [moving, setMoving] = useState<string[] | null>(null);
  const [preview, setPreview] = useState<{ url: string; title: string } | null>(null);
  const notice = useNotice();
  const version = useRef(0);
  const width = useContentWidth();
  const insets = useSafeAreaInsets();
  const twoColumns = width >= 900;

  const load = useCallback(async () => {
    const current = ++version.current;
    try {
      const next = await eventCardTab<FilesData>(eventId, 'files');
      if (current !== version.current) return;
      setState({ eventId, data: { canViewCommercialDocs: next.canViewCommercialDocs === true, folders: next.folders || [], files: next.files || [] } });
      setFailed(false);
    } catch {
      if (current === version.current) setFailed(true);
    }
  }, [eventId]);

  useEffect(() => {
    setFolderId(null);
    setSelected([]);
    setThumbs({});
    void load();
    let active = true;
    // Uprawnienia jak w bazie (RLS `event_files` / `event_folders`) — tylko do pokazania czynności; zapis i tak sprawdza baza.
    Promise.all([
      supabase.rpc('can_view_private_event_content', { p_event_id: eventId }),
      supabase.rpc('can_edit_operational_event_files', { p_event_id: eventId }),
    ]).then(([full, operational]) => {
      if (!active) return;
      setRights({ eventId, value: { full: !full.error && full.data === true, operational: !operational.error && operational.data === true } });
    }).catch(() => { if (active) setRights({ eventId, value: { full: false, operational: false } }); });
    return () => { active = false; };
  }, [eventId, load]);

  const lastRefresh = useRef(refreshKey);
  useEffect(() => {
    if (refreshKey === lastRefresh.current) return;
    lastRefresh.current = refreshKey;
    void load();
  }, [refreshKey, load]);

  const data = state?.eventId === eventId ? state.data : null;
  const can = rights?.eventId === eventId ? rights.value : { full: false, operational: false };
  // Pliki w katalogu głównym może dodawać także ekipa z edycją plików operacyjnych; w folderach — tylko pełny dostęp.
  const canWriteHere = can.full || (can.operational && folderId === null);

  const folder = data && folderId ? data.folders.find((item) => item.id === folderId) ?? null : null;
  useEffect(() => {
    if (data && folderId && !folder) setFolderId(null);
  }, [data, folderId, folder]);

  const crumbs = useMemo(() => {
    if (!data || !folderId) return [] as Folder[];
    const byId = new Map(data.folders.map((item) => [item.id, item] as [string, Folder]));
    const path: Folder[] = [];
    const seen = new Set<string>();
    let current: string | null = folderId;
    while (current && !seen.has(current) && path.length < 20) {
      seen.add(current);
      const item = byId.get(current);
      if (!item) break;
      path.unshift(item);
      current = item.parentId;
    }
    return path;
  }, [data, folderId]);

  const subfolders = useMemo(() => (data ? data.folders.filter((item) => (item.parentId ?? null) === folderId).sort((a, b) => a.name.localeCompare(b.name, 'pl')) : []), [data, folderId]);
  const folderFiles = useMemo(() => {
    if (!data) return [];
    const list = data.files.filter((item) => (item.folderId ?? null) === folderId);
    return sort === 'newest'
      ? list.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      : list.sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  }, [data, folderId, sort]);
  const countIn = useCallback((id: string) => {
    if (!data) return 0;
    const ids = new Set<string>([id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const item of data.folders) if (item.parentId && ids.has(item.parentId) && !ids.has(item.id)) { ids.add(item.id); grew = true; }
    }
    return data.files.filter((file) => file.folderId && ids.has(file.folderId)).length;
  }, [data]);

  // Miniatury zdjęć w otwartym folderze (podpisane adresy na godzinę; każdy plik pytany raz).
  const requested = useRef<Set<string>>(new Set());
  useEffect(() => {
    requested.current = new Set();
  }, [eventId]);
  useEffect(() => {
    const missing = folderFiles.filter((file) => file.mime.startsWith('image/') && !requested.current.has(file.id)).slice(0, 60).map((file) => file.id);
    if (!missing.length) return;
    for (const id of missing) requested.current.add(id);
    eventCardQuery<{ urls: Record<string, string> }>(eventId, 'files', 'urls', { ids: missing.join(',') })
      .then((reply) => setThumbs((current) => ({ ...current, ...(reply.urls || {}) })))
      .catch(() => { for (const id of missing) requested.current.delete(id); });
  }, [folderFiles, eventId]);

  const changed = async (message?: string) => {
    if (message) notice.notify(message);
    setSelected([]);
    await load();
    onChanged?.();
  };

  const action = async <T,>(label: string, name: string, payload: Record<string, unknown>) =>
    notice.run(label, () => eventCardAction<T>(eventId, 'files', name, payload));

  const open = async (file: StoredFile) => {
    const reply = await notice.run('Otwieranie pliku…', () => eventCardQuery<{ urls: Record<string, string> }>(eventId, 'files', 'urls', { ids: file.id }));
    const url = reply?.urls?.[file.id];
    if (url) setPreview({ url, title: file.name });
    else if (reply) notice.notify('Nie udało się otworzyć pliku', true);
  };

  // ── Wysyłanie ────────────────────────────────────────────────────────────────────────────────────────────────────
  const upload = async (picked: PickedMaterial[]) => {
    if (!picked.length) return;
    const target = folderId;
    const sent: Array<{ path: string; name: string; size: number; mime: string }> = [];
    const errors: string[] = [];
    const prepared = await action<{ slots: Array<{ name: string; path: string; url: string }> }>('Przygotowanie wysyłania…', 'prepareUpload', {
      names: picked.map((file) => file.name),
    });
    if (!prepared) return;
    await notice.run(`Wysyłanie ${filesLabel(picked.length)}…`, async () => {
      for (const [index, file] of picked.entries()) {
        const slot = prepared.slots[index];
        if (!slot) { errors.push(file.name); continue; }
        try {
          const result = await FileSystem.uploadAsync(slot.url, file.uri, {
            httpMethod: 'PUT',
            uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
            headers: { 'Content-Type': file.mimeType || 'application/octet-stream', 'cache-control': 'max-age=3600', 'x-upsert': 'false' },
          });
          if (result.status < 200 || result.status >= 300) throw new Error(String(result.status));
          sent.push({ path: slot.path, name: file.name, size: file.size, mime: file.mimeType || 'application/octet-stream' });
        } catch {
          errors.push(file.name);
        }
      }
      return true;
    });
    if (!sent.length) {
      notice.notify(`Błąd wysyłania: ${errors.join(', ') || 'pliki'}. Sprawdź połączenie i spróbuj ponownie.`, true);
      return;
    }
    const saved = await action<{ added: number; failed: string[] }>('Zapisywanie plików…', 'registerUploads', { folderId: target, files: sent });
    if (!saved) return;
    const failedNames = [...errors, ...(saved.failed || [])];
    if (failedNames.length) notice.notify(`Nie dodano: ${failedNames.join(', ')}`, true);
    await changed(failedNames.length ? undefined : saved.added === 1 ? 'Plik został dodany' : `Dodano ${filesLabel(saved.added)}`);
  };

  const pick = async (source: 'camera' | 'library' | 'documents') => {
    try {
      const picked = source === 'documents' ? await pickMaterialDocuments() : await pickMaterialMedia(source);
      await upload(picked);
    } catch (cause) {
      notice.notify(cause instanceof Error && cause.message ? cause.message : 'Nie udało się wybrać plików.', true);
    }
  };

  // ── Foldery, nazwy, przenoszenie, usuwanie ───────────────────────────────────────────────────────────────────────
  const submitPrompt = async () => {
    if (!prompt) return;
    const name = prompt.name.trim();
    if (!name) return notice.notify(prompt.mode === 'folder' ? 'Podaj nazwę folderu.' : 'Podaj nową nazwę.', true);
    const reply = prompt.mode === 'folder'
      ? await action('Tworzenie folderu…', 'createFolder', { name, parentId: prompt.parentId })
      : await action('Zmiana nazwy…', 'rename', { id: prompt.id, kind: prompt.mode === 'rename-folder' ? 'folder' : 'file', name });
    if (!reply) return;
    setPrompt(null);
    await changed(prompt.mode === 'folder' ? 'Folder został utworzony' : prompt.mode === 'rename-folder' ? 'Nazwa folderu została zmieniona' : 'Nazwa pliku została zmieniona');
  };

  const removeFiles = (ids: string[]) => {
    if (!ids.length || !data) return;
    const first = data.files.find((file) => file.id === ids[0]);
    Alert.alert(ids.length === 1 ? 'Usuń plik' : 'Usuń pliki',
      ids.length === 1 ? `Przenieść „${first?.name || 'plik'}” do kosza? Można go przywrócić przez 30 dni.` : `Przenieść ${filesLabel(ids.length)} do kosza? Można je przywrócić przez 30 dni.`,
      [
        { text: 'Anuluj', style: 'cancel' },
        {
          text: 'Usuń', style: 'destructive',
          onPress: () => {
            void (async () => {
              const reply = ids.length === 1
                ? await action('Usuwanie…', 'remove', { id: ids[0], kind: 'file' })
                : await action('Usuwanie…', 'removeFiles', { ids });
              if (reply) await changed(ids.length === 1 ? 'Plik przeniesiono do kosza' : 'Pliki przeniesiono do kosza');
            })();
          },
        },
      ]);
  };

  const removeFolder = (item: Folder) => {
    const count = countIn(item.id);
    Alert.alert('Usuń folder', `Przenieść folder „${item.name}”${count ? ` razem z zawartością (${filesLabel(count)})` : ''} do kosza? Można go przywrócić przez 30 dni.`, [
      { text: 'Anuluj', style: 'cancel' },
      {
        text: 'Usuń', style: 'destructive',
        onPress: () => {
          void (async () => {
            const reply = await action('Usuwanie…', 'remove', { id: item.id, kind: 'folder' });
            if (!reply) return;
            if (folderId === item.id || crumbs.some((crumb) => crumb.id === item.id)) setFolderId(item.parentId);
            await changed('Folder przeniesiono do kosza');
          })();
        },
      },
    ]);
  };

  const move = async (target: string | null) => {
    if (!moving) return;
    const reply = await action('Przenoszenie…', 'paste', { mode: 'cut', ids: moving, folderId: target });
    if (!reply) return;
    setMoving(null);
    await changed('Pliki zostały przeniesione');
  };

  const toggleSelect = (id: string) => setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));

  // ── Widok ────────────────────────────────────────────────────────────────────────────────────────────────────────
  if (!data) {
    if (failed) return <LegacyFiles files={legacyFiles} onRetry={() => void load()} />;
    return <View style={styles.centered}><ActivityIndicator color={colors.primary.gold} /></View>;
  }

  const sheetOpen = addOpen || Boolean(prompt) || Boolean(moving) || Boolean(menuFile) || Boolean(menuFolder);
  const folderOptions: SelectOption[] = [
    { id: '', label: 'Główny katalog' },
    ...data.folders.map((item) => {
      const names: string[] = [];
      const seen = new Set<string>();
      let current: Folder | undefined = item;
      while (current && !seen.has(current.id) && names.length < 20) {
        seen.add(current.id);
        names.unshift(current.name);
        current = current.parentId ? data.folders.find((other) => other.id === current?.parentId) : undefined;
      }
      return { id: item.id, label: names.join(' / ') };
    }).sort((a, b) => a.label.localeCompare(b.label, 'pl')),
  ];

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.heading}>Pliki</Text>
          <Text style={styles.muted}>{filesLabel(data.files.length)} · {data.folders.length} folderów</Text>
        </View>
        {canWriteHere ? <SmallButton label="Dodaj" icon="upload" primary onPress={() => setAddOpen(true)} /> : null}
        {can.full ? <SmallButton label="Nowy folder" icon="folder-plus" onPress={() => setPrompt({ mode: 'folder', id: null, parentId: folderId, name: '' })} /> : null}
      </View>

      <View style={styles.crumbs}>
        <TouchableOpacity onPress={() => { setFolderId(null); setSelected([]); }} accessibilityRole="button">
          <Text style={[styles.crumb, !folderId && styles.crumbActive]}>Główny</Text>
        </TouchableOpacity>
        {crumbs.map((crumb) => (
          <React.Fragment key={crumb.id}>
            <Feather name="chevron-right" size={14} color={colors.text.tertiary} />
            <TouchableOpacity onPress={() => { setFolderId(crumb.id); setSelected([]); }} accessibilityRole="button">
              <Text style={[styles.crumb, crumb.id === folderId && styles.crumbActive]} numberOfLines={1}>{crumb.name}</Text>
            </TouchableOpacity>
          </React.Fragment>
        ))}
      </View>

      <View style={styles.toolbar}>
        <View style={styles.flex}><Segmented value={sort} options={SORT_OPTIONS} onChange={setSort} /></View>
        {selected.length ? (
          <>
            <Text style={styles.muted}>Zaznaczone: {selected.length}</Text>
            {can.full ? <SmallButton label="Przenieś" icon="folder" onPress={() => setMoving(selected)} /> : null}
            {canWriteHere ? <SmallButton label="Usuń" icon="trash-2" danger onPress={() => removeFiles(selected)} /> : null}
            <SmallButton label="Anuluj" icon="x" onPress={() => setSelected([])} />
          </>
        ) : null}
      </View>

      {notice.scope.toast && !sheetOpen ? (
        <View style={[styles.banner, notice.scope.toast.error ? styles.bannerError : styles.bannerOk]} accessibilityLiveRegion="polite">
          <Feather name={notice.scope.toast.error ? 'alert-circle' : 'check-circle'} size={15} color={notice.scope.toast.error ? colors.status.error : colors.status.success} />
          <Text style={styles.bannerText}>{notice.scope.toast.text}</Text>
        </View>
      ) : null}

      {subfolders.length === 0 && folderFiles.length === 0 ? (
        <View style={styles.empty}>
          <Feather name={folderId ? 'folder' : 'file'} size={36} color={colors.text.tertiary} />
          <Text style={styles.muted}>{folderId ? 'Folder jest pusty.' : 'Brak plików'}</Text>
          {canWriteHere ? <SmallButton label="Dodaj pliki" icon="upload" primary onPress={() => setAddOpen(true)} /> : null}
        </View>
      ) : (
        <View style={[styles.grid, twoColumns && styles.gridTwo]}>
          {subfolders.map((item) => (
            <TouchableOpacity key={item.id} style={[styles.row, twoColumns && styles.rowHalf]} onPress={() => { setFolderId(item.id); setSelected([]); }}
              onLongPress={can.full ? () => setMenuFolder(item) : undefined} accessibilityRole="button" accessibilityLabel={`Folder ${item.name}`}>
              <View style={[styles.icon, styles.iconFolder]}><Feather name="folder" size={18} color={colors.primary.gold} /></View>
              <View style={styles.flex}>
                <Text style={styles.name} numberOfLines={2}>{item.name}</Text>
                <Text style={styles.muted}>{filesLabel(countIn(item.id))}</Text>
              </View>
              {can.full ? (
                <TouchableOpacity onPress={() => setMenuFolder(item)} hitSlop={8} style={styles.more} accessibilityRole="button" accessibilityLabel={`Czynności folderu ${item.name}`}>
                  <Feather name="more-horizontal" size={18} color={colors.text.secondary} />
                </TouchableOpacity>
              ) : <Feather name="chevron-right" size={18} color={colors.text.tertiary} />}
            </TouchableOpacity>
          ))}
          {folderFiles.map((file) => {
            const active = selected.includes(file.id);
            return (
              <TouchableOpacity key={file.id} style={[styles.row, twoColumns && styles.rowHalf, active && styles.rowSelected]}
                onPress={() => (selected.length ? toggleSelect(file.id) : void open(file))}
                onLongPress={() => toggleSelect(file.id)} accessibilityRole="button" accessibilityState={{ selected: active }}
                accessibilityHint="Przytrzymaj, aby zaznaczyć">
                {thumbs[file.id] ? <Image source={{ uri: thumbs[file.id] }} style={styles.thumb} /> : (
                  <View style={styles.icon}><Feather name={iconFor(file.mime, file.originalName)} size={17} color={colors.primary.gold} /></View>
                )}
                <View style={styles.flex}>
                  <Text style={styles.name} numberOfLines={2}>{file.name}</Text>
                  <Text style={styles.muted}>{[sizeLabel(file.size), dateLabel(file.createdAt)].filter(Boolean).join(' · ')}</Text>
                </View>
                {active ? <Feather name="check-circle" size={18} color={colors.primary.gold} /> : (
                  <TouchableOpacity onPress={() => setMenuFile(file)} hitSlop={8} style={styles.more} accessibilityRole="button" accessibilityLabel={`Czynności pliku ${file.name}`}>
                    <Feather name="more-horizontal" size={18} color={colors.text.secondary} />
                  </TouchableOpacity>
                )}
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      <NoticeScope value={notice.scope}>
        <Sheet visible={addOpen} title="Dodaj pliki" subtitle={folder ? `Do folderu: ${folder.name}` : 'Do katalogu głównego eventu'} width={460}
          onClose={() => setAddOpen(false)}
          footer={<TouchableOpacity onPress={() => setAddOpen(false)} style={kit.secondary}><Text style={kit.secondaryText}>Anuluj</Text></TouchableOpacity>}>
          {([
            { source: 'camera', icon: 'camera', label: 'Zrób zdjęcie lub film' },
            { source: 'library', icon: 'image', label: 'Wybierz z galerii (do 20)' },
            { source: 'documents', icon: 'file-plus', label: 'Wybierz pliki z urządzenia' },
          ] as const).map((item) => (
            <TouchableOpacity key={item.source} style={styles.menuItem} accessibilityRole="button"
              onPress={() => { setAddOpen(false); afterModal(() => void pick(item.source)); }}>
              <Feather name={item.icon} size={18} color={colors.primary.gold} />
              <Text style={styles.menuText}>{item.label}</Text>
            </TouchableOpacity>
          ))}
        </Sheet>

        <Sheet visible={Boolean(menuFile)} title={menuFile?.name || 'Plik'} subtitle={menuFile ? [sizeLabel(menuFile.size), dateLabel(menuFile.createdAt)].filter(Boolean).join(' · ') : undefined}
          width={460} onClose={() => setMenuFile(null)}
          footer={<TouchableOpacity onPress={() => setMenuFile(null)} style={kit.secondary}><Text style={kit.secondaryText}>Zamknij</Text></TouchableOpacity>}>
          {menuFile ? ([
            { key: 'open', icon: 'eye', label: 'Podgląd', show: true, run: () => void open(menuFile) },
            { key: 'select', icon: 'check-square', label: 'Zaznacz', show: true, run: () => toggleSelect(menuFile.id) },
            { key: 'rename', icon: 'edit-2', label: 'Zmień nazwę…', show: canWriteHere, run: () => setPrompt({ mode: 'rename-file', id: menuFile.id, parentId: null, name: menuFile.name }) },
            { key: 'move', icon: 'folder', label: 'Przenieś do folderu…', show: can.full, run: () => setMoving([menuFile.id]) },
            { key: 'remove', icon: 'trash-2', label: 'Usuń', show: canWriteHere, danger: true, run: () => removeFiles([menuFile.id]) },
          ] as Array<{ key: string; icon: React.ComponentProps<typeof Feather>['name']; label: string; show: boolean; danger?: boolean; run: () => void }>)
            .filter((item) => item.show).map((item) => (
              <TouchableOpacity key={item.key} style={styles.menuItem} accessibilityRole="button" onPress={() => { setMenuFile(null); afterModal(item.run); }}>
                <Feather name={item.icon} size={17} color={item.danger ? colors.status.error : colors.primary.gold} />
                <Text style={[styles.menuText, item.danger && { color: colors.status.error }]}>{item.label}</Text>
              </TouchableOpacity>
            )) : null}
        </Sheet>

        <Sheet visible={Boolean(menuFolder)} title={menuFolder?.name || 'Folder'} subtitle={menuFolder ? filesLabel(countIn(menuFolder.id)) : undefined}
          width={460} onClose={() => setMenuFolder(null)}
          footer={<TouchableOpacity onPress={() => setMenuFolder(null)} style={kit.secondary}><Text style={kit.secondaryText}>Zamknij</Text></TouchableOpacity>}>
          {menuFolder ? ([
            { key: 'open', icon: 'folder', label: 'Otwórz', run: () => { setFolderId(menuFolder.id); setSelected([]); } },
            { key: 'sub', icon: 'folder-plus', label: 'Nowy podfolder…', run: () => setPrompt({ mode: 'folder', id: null, parentId: menuFolder.id, name: '' }) },
            { key: 'rename', icon: 'edit-2', label: 'Zmień nazwę…', run: () => setPrompt({ mode: 'rename-folder', id: menuFolder.id, parentId: null, name: menuFolder.name }) },
            { key: 'remove', icon: 'trash-2', label: 'Usuń', danger: true, run: () => removeFolder(menuFolder) },
          ] as Array<{ key: string; icon: React.ComponentProps<typeof Feather>['name']; label: string; danger?: boolean; run: () => void }>).map((item) => (
            <TouchableOpacity key={item.key} style={styles.menuItem} accessibilityRole="button" onPress={() => { setMenuFolder(null); afterModal(item.run); }}>
              <Feather name={item.icon} size={17} color={item.danger ? colors.status.error : colors.primary.gold} />
              <Text style={[styles.menuText, item.danger && { color: colors.status.error }]}>{item.label}</Text>
            </TouchableOpacity>
          )) : null}
        </Sheet>

        <Sheet visible={Boolean(prompt)} width={460}
          title={prompt?.mode === 'folder' ? 'Nowy folder' : prompt?.mode === 'rename-folder' ? 'Zmień nazwę folderu' : 'Zmień nazwę pliku'}
          subtitle={prompt?.mode === 'folder' ? 'Nazwy dokumentacji handlowej (umowy, faktury, oferty, kalkulacje, rozliczenia) są zarezerwowane.' : undefined}
          onClose={() => { if (!notice.busy) setPrompt(null); }}
          footer={<SheetActions onCancel={() => setPrompt(null)} onConfirm={() => void submitPrompt()} label={prompt?.mode === 'folder' ? 'Utwórz' : 'Zapisz'}
            saving={Boolean(notice.busy)} disabled={!prompt?.name.trim()} />}>
          <TextInput value={prompt?.name ?? ''} onChangeText={(name) => setPrompt((current) => (current ? { ...current, name } : current))} style={kit.input}
            placeholder={prompt?.mode === 'folder' ? 'Nazwa folderu' : 'Nowa nazwa'} placeholderTextColor={colors.text.tertiary} autoFocus
            returnKeyType="done" onSubmitEditing={() => void submitPrompt()} />
        </Sheet>

        <Sheet visible={Boolean(moving)} title="Przenieś do folderu" subtitle={moving ? filesLabel(moving.length) : undefined} width={520}
          onClose={() => { if (!notice.busy) setMoving(null); }}
          footer={<TouchableOpacity onPress={() => setMoving(null)} style={kit.secondary}><Text style={kit.secondaryText}>Anuluj</Text></TouchableOpacity>}>
          <SelectList options={folderOptions} selected={[]} onToggle={(id) => void move(id || null)} searchable={folderOptions.length > 8} maxHeight={420} />
        </Sheet>
      </NoticeScope>

      <Modal visible={Boolean(notice.busy) && !sheetOpen} transparent animationType="fade" onRequestClose={() => undefined}>
        <View style={styles.busy}>
          <View style={styles.busyCard}>
            <ActivityIndicator color={colors.primary.gold} />
            <Text style={styles.bannerText}>{notice.busy}</Text>
          </View>
        </View>
      </Modal>

      <Modal visible={Boolean(preview)} animationType="slide" onRequestClose={() => setPreview(null)} supportedOrientations={['portrait', 'landscape']}>
        <View style={[styles.previewContainer, { paddingTop: insets.top }]}>
          <View style={styles.previewHeader}>
            <Text style={styles.previewTitle} numberOfLines={1}>{preview?.title}</Text>
            <TouchableOpacity onPress={() => setPreview(null)} accessibilityRole="button" accessibilityLabel="Zamknij podgląd">
              <Feather name="x" size={26} color={colors.text.primary} />
            </TouchableOpacity>
          </View>
          {preview ? <WebView source={{ uri: preview.url }} style={styles.flex} startInLoadingState /> : null}
        </View>
      </Modal>
    </View>
  );
}

/** Dotychczasowa lista do odczytu (bez serwera CRM): pliki pogrupowane według ścieżki folderu, podgląd z magazynu. */
function LegacyFiles({ files, onRetry }: { files: EventFile[]; onRetry: () => void }) {
  const [preview, setPreview] = useState<{ url: string; title: string } | null>(null);
  const insets = useSafeAreaInsets();
  const label = (file: EventFile) => (file.folder_id ? file.folder_path?.trim() || file.folder?.name?.trim() || null : null);
  const groups = [...new Set(files.map(label).filter((item): item is string => Boolean(item)))].sort((a, b) => a.localeCompare(b, 'pl-PL'));
  const ungrouped = files.filter((file) => !label(file));
  const name = (file: EventFile) => file.name || file.original_name || decodeURIComponent(file.file_path.split('/').pop() || '') || 'Plik bez nazwy';
  const openFile = async (file: EventFile) => {
    const { data, error } = await supabase.storage.from('event-files').createSignedUrl(file.file_path, 3600);
    if (error || !data?.signedUrl) {
      Alert.alert('Błąd', 'Nie udało się otworzyć pliku');
      return;
    }
    setPreview({ url: data.signedUrl, title: name(file) });
  };
  const row = (file: EventFile) => (
    <TouchableOpacity key={file.id} style={styles.row} onPress={() => void openFile(file)} accessibilityRole="button">
      <View style={styles.icon}><Feather name={iconFor(file.mime_type || '', name(file))} size={16} color={colors.primary.gold} /></View>
      <View style={styles.flex}>
        <Text style={styles.name} numberOfLines={2}>{name(file)}</Text>
        <Text style={styles.muted}>{[sizeLabel(file.file_size || 0), dateLabel(file.created_at),
          file.uploaded_by_employee ? `${file.uploaded_by_employee.name} ${file.uploaded_by_employee.surname}` : ''].filter(Boolean).join(' · ')}</Text>
      </View>
      <Feather name="eye" size={16} color={colors.text.tertiary} />
    </TouchableOpacity>
  );
  return (
    <View style={styles.container}>
      <View style={[styles.banner, styles.bannerError]}>
        <Feather name="wifi-off" size={15} color={colors.status.error} />
        <Text style={styles.bannerText}>Brak połączenia z serwerem CRM — pliki tylko do podglądu.</Text>
        <TouchableOpacity onPress={onRetry} accessibilityRole="button"><Text style={styles.crumbActive}>Odśwież</Text></TouchableOpacity>
      </View>
      {files.length === 0 ? (
        <View style={styles.empty}><Feather name="file" size={36} color={colors.text.tertiary} /><Text style={styles.muted}>Brak plików</Text></View>
      ) : null}
      {groups.map((group) => (
        <View key={group}>
          <View style={styles.groupHeader}><Feather name="folder" size={14} color={colors.primary.gold} /><Text style={styles.groupName}>{group}</Text></View>
          {files.filter((file) => label(file) === group).map(row)}
        </View>
      ))}
      {ungrouped.length ? (
        <View>
          {groups.length ? <View style={styles.groupHeader}><Feather name="file" size={14} color={colors.primary.gold} /><Text style={styles.groupName}>Pozostałe</Text></View> : null}
          {ungrouped.map(row)}
        </View>
      ) : null}
      <Modal visible={Boolean(preview)} animationType="slide" onRequestClose={() => setPreview(null)} supportedOrientations={['portrait', 'landscape']}>
        <View style={[styles.previewContainer, { paddingTop: insets.top }]}>
          <View style={styles.previewHeader}>
            <Text style={styles.previewTitle} numberOfLines={1}>{preview?.title}</Text>
            <TouchableOpacity onPress={() => setPreview(null)} accessibilityRole="button" accessibilityLabel="Zamknij podgląd">
              <Feather name="x" size={26} color={colors.text.primary} />
            </TouchableOpacity>
          </View>
          {preview ? <WebView source={{ uri: preview.url }} style={styles.flex} startInLoadingState /> : null}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: spacing.md, gap: 10 },
  centered: { padding: 40, alignItems: 'center' },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  headerText: { flex: 1, minWidth: 180 },
  heading: { fontFamily: 'MBFAtom', textTransform: 'uppercase', fontSize: 16, fontWeight: '400', color: colors.text.primary },
  muted: { color: colors.text.tertiary, fontSize: 12 },
  crumbs: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },
  crumb: { color: colors.text.secondary, fontSize: 13, paddingVertical: 6, maxWidth: 220 },
  crumbActive: { color: colors.primary.gold, fontWeight: '600', fontSize: 13 },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10 },
  bannerError: { backgroundColor: 'rgba(239,68,68,0.12)' },
  bannerOk: { backgroundColor: 'rgba(34,197,94,0.12)' },
  bannerText: { flex: 1, color: colors.text.primary, fontSize: 13 },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 40 },
  grid: { gap: 2 },
  gridTwo: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 6, borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border.default, borderRadius: 8,
  },
  rowHalf: { width: '49.3%' },
  rowSelected: { backgroundColor: colors.primary.gold + '1f' },
  icon: { width: 40, height: 40, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary.gold + '15' },
  iconFolder: { backgroundColor: glow(0.06) },
  thumb: { width: 40, height: 40, borderRadius: 8, backgroundColor: colors.background.tertiary },
  name: { color: colors.text.primary, fontSize: 13, fontWeight: '600' },
  more: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: 4 },
  menuText: { color: colors.text.primary, fontSize: 15 },
  groupHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, marginTop: 8 },
  groupName: { fontSize: 13, fontWeight: '700', color: colors.primary.gold },
  busy: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)' },
  busyCard: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 16, borderRadius: 14, backgroundColor: colors.background.elevated },
  previewContainer: { flex: 1, backgroundColor: colors.background.primary },
  previewHeader: {
    height: 60, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16,
    backgroundColor: colors.background.secondary, borderBottomWidth: 1, borderBottomColor: colors.border.default,
  },
  previewTitle: { fontFamily: 'MBFAtom', textTransform: 'uppercase', flex: 1, fontSize: 14, color: colors.text.primary, fontWeight: '400', marginRight: 12 },
  warning: { color: tone('#fbbf24'), fontSize: 12 },
});
