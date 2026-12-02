import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { decode as decodeBase64 } from 'base64-arraybuffer';
import { WebView } from 'react-native-webview';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DayField, Label, NoticeScope, SelectField, Sheet, SheetActions, SmallButton, kit, useNotice } from '../Inquiries/InquiryKit';
import { supabase } from '../../lib/supabase';
import { CRM_URL } from '../../lib/eventCardApi';
import {
  VEHICLE_DOCUMENTS_BUCKET,
  VEHICLE_DOCUMENT_MAX_PARTS,
  VEHICLE_DOCUMENT_TYPES,
  compareVehicleDocuments,
  vehicleDocumentDay,
  vehicleDocumentExpiry,
  vehicleDocumentFileProblem,
  vehicleDocumentKind,
  vehicleDocumentMergeable,
  vehicleDocumentMime,
  vehicleDocumentPartTitle,
  vehicleDocumentPath,
  vehicleDocumentSize,
  vehicleDocumentTypeLabel,
  vehicleEssentialDocuments,
  type VehicleDocumentExpiryState,
  type VehicleDocumentType,
} from '../../lib/vehicleDocuments';
import { borderRadius, colors, spacing, typography } from '../../theme';

/*
 * Szczegóły pojazdu → „Dokumenty” (telefon; w CRM `VehicleDocumentsPanel`, na Macu `FleetDocumentsTab`): najważniejsze
 * dokumenty (dowód rejestracyjny, polisa, przegląd), lista z terminem ważności i podgląd pliku. Zarządzanie flotą
 * i administrator dodają dokumenty (zdjęcia kolejnych stron z aparatu, z galerii albo pliki), edytują opis i usuwają. Kilka
 * stron (zdjęcia JPG/PNG, PDF) łączy się w jeden PDF na serwerze CRM (`documentMerge` w `/bridge/native/v1/fleet` — ten sam kod
 * co w CRM), w kolejności z listy; pliki Word/Excel zapisują się jako części dokumentu („Tytuł (1/2)”). Pliki w prywatnym magazynie `vehicle-documents`, dostęp rozstrzyga baza (migracja 20261208100000).
 */

type Uploader = { name: string | null; surname: string | null };

type VehicleDocumentRow = {
  id: string;
  type: string;
  title: string;
  description: string | null;
  document_number: string | null;
  issue_date: string | null;
  expiry_date: string | null;
  file_url: string;
  file_name: string | null;
  file_size: number | null;
  file_type: string | null;
  created_at: string | null;
  uploader?: Uploader | Uploader[] | null;
};

type PickedFile = { uri: string; name: string; mimeType: string; size: number };

type DocumentForm = { type: VehicleDocumentType; title: string; number: string; issued: string; expires: string; description: string };

type Editor = { mode: 'add'; type?: VehicleDocumentType } | { mode: 'edit'; document: VehicleDocumentRow };

const FIELDS =
  'id,type,title,description,document_number,issue_date,expiry_date,file_url,file_name,file_size,file_type,created_at,' +
  'uploader:employees!vehicle_documents_uploaded_by_fkey(name,surname)';

const PICKER_TYPES = [
  'application/pdf', 'image/*', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
];

const EXPIRY_COLOR: Record<VehicleDocumentExpiryState, string> = {
  none: colors.text.tertiary,
  valid: colors.status.success,
  expiring: colors.status.warning,
  expired: colors.status.error,
};

const uploaderName = (row: VehicleDocumentRow) => {
  const person = Array.isArray(row.uploader) ? row.uploader[0] : row.uploader;
  return [person?.name, person?.surname].filter(Boolean).join(' ');
};

const errorText = (error: unknown, fallback: string) => (error as { message?: string } | null)?.message || fallback;

/** Strony wgrane do magazynu → jeden PDF i jeden dokument (serwer CRM łączy i usuwa części). */
async function mergeOnServer(vehicleId: string, paths: string[], data: Record<string, unknown>) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Zaloguj się ponownie.');
  const response = await fetch(`${CRM_URL}/bridge/native/v1/fleet`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      'x-mavinci-client': 'phone',
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ op: 'documentMerge', vehicleId, paths, data }),
  });
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  if (!response.ok) throw new Error(body?.error || `Nie udało się połączyć stron w jeden PDF (HTTP ${response.status}).`);
}

async function sizeOf(uri: string, known?: number | null): Promise<number> {
  if (known && known > 0) return known;
  try {
    const info = await FileSystem.getInfoAsync(uri);
    return info.exists && 'size' in info ? Number(info.size) || 0 : 0;
  } catch {
    return 0;
  }
}

function initialForm(editor: Editor): DocumentForm {
  if (editor.mode === 'edit') {
    const row = editor.document;
    return {
      type: VEHICLE_DOCUMENT_TYPES.find((option) => option.value === row.type)?.value ?? 'other',
      title: row.title,
      number: row.document_number || '',
      issued: (row.issue_date || '').slice(0, 10),
      expires: (row.expiry_date || '').slice(0, 10),
      description: row.description || '',
    };
  }
  const type = editor.type ?? 'registration';
  return { type, title: vehicleDocumentTypeLabel(type), number: '', issued: '', expires: '', description: '' };
}

export default function VehicleDocumentsSection({ vehicleId, vehicleTitle, canManage }: {
  vehicleId: string;
  vehicleTitle: string;
  canManage: boolean;
}) {
  const insets = useSafeAreaInsets();
  const notice = useNotice();
  const [documents, setDocuments] = useState<VehicleDocumentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ url: string; title: string } | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [form, setForm] = useState<DocumentForm>(() => initialForm({ mode: 'add' }));
  const [titleTouched, setTitleTouched] = useState(false);
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [mergeOn, setMergeOn] = useState(true);
  const request = useRef(0);

  const load = useCallback(async () => {
    const current = ++request.current;
    setLoading(true);
    const { data, error } = await supabase
      .from('vehicle_documents')
      .select(FIELDS)
      .eq('vehicle_id', vehicleId)
      .order('created_at', { ascending: false });
    if (current !== request.current) return;
    if (error) {
      setLoadError('Nie udało się wczytać dokumentów pojazdu.');
    } else {
      setDocuments(((data || []) as unknown as VehicleDocumentRow[]).sort(compareVehicleDocuments));
      setLoadError(null);
    }
    setLoading(false);
  }, [vehicleId]);

  useEffect(() => {
    void load();
  }, [load]);

  const essentials = useMemo(() => vehicleEssentialDocuments(documents), [documents]);
  const typeOptions = useMemo(
    () => VEHICLE_DOCUMENT_TYPES.map((option) => ({ id: option.value, label: option.label, detail: option.hint })),
    [],
  );

  const openEditor = (next: Editor) => {
    setForm(initialForm(next));
    setTitleTouched(next.mode === 'edit');
    setFiles([]);
    setMergeOn(true);
    setEditor(next);
  };

  const openDocument = async (row: VehicleDocumentRow) => {
    if (opening) return;
    setOpening(row.id);
    const { data, error } = await supabase.storage.from(VEHICLE_DOCUMENTS_BUCKET).createSignedUrl(row.file_url, 3600);
    setOpening(null);
    if (error || !data?.signedUrl) {
      Alert.alert('Błąd', 'Nie udało się otworzyć dokumentu.');
      return;
    }
    setPreview({ url: data.signedUrl, title: row.title });
  };

  const removeDocument = (row: VehicleDocumentRow) => {
    Alert.alert('Usuń dokument', `Usunąć „${row.title}”? Plik zostanie usunięty na stałe.`, [
      { text: 'Anuluj', style: 'cancel' },
      {
        text: 'Usuń',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            const { data, error } = await supabase.from('vehicle_documents').delete().eq('id', row.id).select('id');
            if (error || !data?.length) {
              Alert.alert('Nie udało się usunąć', errorText(error, 'Nie masz uprawnień do usunięcia tego dokumentu.'));
              return;
            }
            await supabase.storage.from(VEHICLE_DOCUMENTS_BUCKET).remove([row.file_url]);
            await load();
          })();
        },
      },
    ]);
  };

  const acceptFiles = async (raw: { uri: string; name?: string | null; mimeType?: string | null; size?: number | null }[]) => {
    const accepted: PickedFile[] = [];
    const problems: string[] = [];
    for (const [index, item] of raw.entries()) {
      const fallbackName = `zdjecie-${Date.now()}-${index + 1}.jpg`;
      const name = item.name || item.uri.split('?')[0].split('/').pop() || fallbackName;
      const mimeType = vehicleDocumentMime(name, item.mimeType) || '';
      const size = await sizeOf(item.uri, item.size);
      const problem = vehicleDocumentFileProblem(name, size, mimeType);
      if (problem) problems.push(problem);
      else accepted.push({ uri: item.uri, name, mimeType, size });
    }
    if (accepted.length) setFiles((current) => [...current, ...accepted]);
    if (problems.length) notice.notify(problems.join('\n'), true);
  };

  const pickPhotos = async (source: 'camera' | 'library') => {
    const permission =
      source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      notice.notify(source === 'camera' ? 'Zezwól aplikacji na dostęp do aparatu.' : 'Zezwól aplikacji na dostęp do zdjęć.', true);
      return;
    }
    const options: ImagePicker.ImagePickerOptions = {
      mediaTypes: ['images'],
      quality: 0.8,
      exif: false,
      allowsMultipleSelection: source === 'library',
      selectionLimit: source === 'library' ? 10 : 1,
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    };
    const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    if (result.canceled || !result.assets?.length) return;
    await acceptFiles(result.assets.map((asset) => ({ uri: asset.uri, name: asset.fileName, mimeType: asset.mimeType, size: asset.fileSize })));
  };

  const pickFiles = async () => {
    const result = await DocumentPicker.getDocumentAsync({ type: PICKER_TYPES, multiple: true, copyToCacheDirectory: true });
    if (result.canceled || !result.assets?.length) return;
    await acceptFiles(result.assets.map((asset) => ({ uri: asset.uri, name: asset.name, mimeType: asset.mimeType, size: asset.size })));
  };

  const fields = () => ({
    type: form.type,
    title: form.title.trim().slice(0, 200) || vehicleDocumentTypeLabel(form.type),
    document_number: form.number.trim().slice(0, 120) || null,
    issue_date: form.issued || null,
    expiry_date: form.expires || null,
    description: form.description.trim().slice(0, 4000) || null,
  });

  const datesInvalid = Boolean(form.issued && form.expires && form.expires < form.issued);
  const mergeable = files.length > 1 && files.every((file) => vehicleDocumentMergeable(file.name, file.mimeType));
  const merging = mergeable && mergeOn;
  const tooMany = files.length > VEHICLE_DOCUMENT_MAX_PARTS;
  const canSubmit = Boolean(editor) && !datesInvalid && !tooMany && (editor?.mode === 'edit' || files.length > 0);

  const moveFile = (index: number, offset: number) => {
    setFiles((current) => {
      const target = index + offset;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  /** Plik z telefonu do magazynu dokumentów pojazdu; zwraca ścieżkę. */
  const uploadFile = async (file: PickedFile) => {
    const path = vehicleDocumentPath(vehicleId, file.name, `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
    const base64 = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
    const upload = await supabase.storage
      .from(VEHICLE_DOCUMENTS_BUCKET)
      .upload(path, decodeBase64(base64), { contentType: file.mimeType, upsert: false });
    if (upload.error) throw new Error(`${file.name}: ${upload.error.message}`);
    return path;
  };

  const submit = async () => {
    if (!editor || !canSubmit) return;
    const base = fields();
    if (editor.mode === 'edit') {
      const saved = await notice.run('Zapisywanie dokumentu…', async () => {
        const { data, error } = await supabase.from('vehicle_documents').update(base).eq('id', editor.document.id).select('id');
        if (error) throw error;
        if (!data?.length) throw new Error('Nie masz uprawnień do edycji tego dokumentu.');
        return true;
      });
      if (saved) {
        setEditor(null);
        await load();
      }
      return;
    }
    if (merging) {
      // Strony jednego dokumentu: pliki do magazynu, potem serwer CRM łączy je w jeden PDF i zapisuje dokument.
      const merged = await notice.run(`Łączenie ${files.length} stron w jeden PDF…`, async () => {
        const paths: string[] = [];
        try {
          for (const file of files) paths.push(await uploadFile(file));
        } catch (error) {
          if (paths.length) await supabase.storage.from(VEHICLE_DOCUMENTS_BUCKET).remove(paths);
          throw error;
        }
        await mergeOnServer(vehicleId, paths, {
          type: base.type, title: base.title, number: base.document_number ?? '', issued: base.issue_date, expires: base.expiry_date,
          description: base.description ?? '',
        });
        return true;
      });
      if (merged) {
        setEditor(null);
        setFiles([]);
      }
      await load();
      return;
    }
    const added = await notice.run('Przesyłanie dokumentu…', async () => {
      const { data: auth } = await supabase.auth.getUser();
      let count = 0;
      for (const [index, file] of files.entries()) {
        const path = await uploadFile(file);
        const { error } = await supabase.from('vehicle_documents').insert({
          vehicle_id: vehicleId,
          ...base,
          title: vehicleDocumentPartTitle(base.title, index, files.length),
          file_url: path,
          file_name: file.name.slice(0, 255),
          file_size: file.size,
          file_type: file.mimeType,
          uploaded_by: auth.user?.id ?? null,
        });
        if (error) {
          await supabase.storage.from(VEHICLE_DOCUMENTS_BUCKET).remove([path]);
          throw new Error(`${file.name}: ${error.message}`);
        }
        count += 1;
        // Zapisane pliki znikają z listy — ponowienie po błędzie nie doda ich drugi raz.
        setFiles((current) => current.filter((item) => item.uri !== file.uri));
      }
      return count;
    });
    if (added) {
      setEditor(null);
      setFiles([]);
    }
    await load();
  };

  return (
    <View style={styles.section}>
      <View style={styles.heading}>
        <View style={styles.flex}>
          <Text style={styles.sectionTitle}>Dokumenty</Text>
          <Text style={styles.hint}>Dowód rejestracyjny, polisy, przeglądy i umowy pojazdu.</Text>
        </View>
        {canManage ? <SmallButton label="Dodaj" icon="plus" onPress={() => openEditor({ mode: 'add' })} /> : null}
      </View>

      {loading ? (
        <ActivityIndicator color={colors.primary.gold} style={styles.loader} />
      ) : loadError ? (
        <TouchableOpacity onPress={() => void load()} style={styles.errorBox} accessibilityRole="button">
          <Text style={styles.errorText}>{loadError} Dotknij, aby spróbować ponownie.</Text>
        </TouchableOpacity>
      ) : (
        <>
          <View style={styles.essentials}>
            {essentials.map((item) => {
              const missing = !item.present;
              const color = missing ? colors.status.warning : EXPIRY_COLOR[item.expiry.state];
              const warn = missing || item.expiry.state === 'expired' || item.expiry.state === 'expiring';
              return (
                <TouchableOpacity
                  key={item.type}
                  style={[styles.essential, missing && styles.essentialMissing]}
                  disabled={!(missing && canManage)}
                  onPress={() => openEditor({ mode: 'add', type: item.type })}
                  accessibilityRole={missing && canManage ? 'button' : undefined}
                >
                  <Feather name={warn ? 'alert-triangle' : 'check-circle'} size={15} color={warn ? color : colors.status.success} />
                  <Text style={styles.essentialLabel} numberOfLines={2}>{item.label}</Text>
                  <Text style={[styles.essentialStatus, { color }]} numberOfLines={1}>
                    {missing ? (canManage ? 'Brak — dodaj' : 'Brak skanu') : item.expiry.label || 'Bez terminu'}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {documents.length === 0 ? (
            <Text style={styles.empty}>Brak dokumentów pojazdu.</Text>
          ) : (
            documents.map((row) => {
              const expiry = vehicleDocumentExpiry(row.expiry_date);
              const kind = vehicleDocumentKind(row.file_name || row.file_url, row.file_type);
              const meta = [
                vehicleDocumentTypeLabel(row.type),
                row.document_number ? `Nr ${row.document_number}` : '',
                vehicleDocumentSize(row.file_size),
                uploaderName(row),
                row.created_at ? vehicleDocumentDay(row.created_at.slice(0, 10)) : '',
              ].filter(Boolean);
              return (
                <TouchableOpacity key={row.id} style={styles.row} onPress={() => void openDocument(row)} accessibilityRole="button">
                  <View style={styles.icon}>
                    {opening === row.id ? (
                      <ActivityIndicator size="small" color={colors.primary.gold} />
                    ) : (
                      <Feather name={kind === 'image' ? 'image' : 'file-text'} size={16} color={colors.primary.gold} />
                    )}
                  </View>
                  <View style={styles.flex}>
                    <Text style={styles.title} numberOfLines={2}>{row.title}</Text>
                    <Text style={styles.meta} numberOfLines={2}>{meta.join(' · ')}</Text>
                    {expiry.label ? <Text style={[styles.expiry, { color: EXPIRY_COLOR[expiry.state] }]}>{expiry.label}</Text> : null}
                  </View>
                  {canManage ? (
                    <View style={styles.actions}>
                      <TouchableOpacity onPress={() => openEditor({ mode: 'edit', document: row })} style={kit.iconButton} accessibilityLabel="Edytuj dokument">
                        <Feather name="edit-2" size={15} color={colors.text.tertiary} />
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => removeDocument(row)} style={kit.iconButton} accessibilityLabel="Usuń dokument">
                        <Feather name="trash-2" size={15} color={colors.status.error} />
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <Feather name="eye" size={16} color={colors.text.tertiary} />
                  )}
                </TouchableOpacity>
              );
            })
          )}
        </>
      )}

      <NoticeScope value={notice.scope}>
        <Sheet
          visible={Boolean(editor)}
          title={editor?.mode === 'edit' ? 'Edytuj dokument' : 'Dodaj dokument pojazdu'}
          subtitle={vehicleTitle}
          onClose={() => (notice.busy ? undefined : setEditor(null))}
          footer={
            <SheetActions
              onCancel={() => setEditor(null)}
              onConfirm={() => void submit()}
              label={editor?.mode === 'edit' ? 'Zapisz' : files.length > 1 ? (merging ? `Dodaj (${files.length} stron w PDF)` : `Dodaj (${files.length})`) : 'Dodaj dokument'}
              disabled={!canSubmit}
              saving={Boolean(notice.busy)}
            />
          }
        >
          <Label>Rodzaj dokumentu</Label>
          <SelectField
            value={form.type}
            options={typeOptions}
            onChange={(id) => {
              const type = id as VehicleDocumentType;
              setForm((current) => ({ ...current, type, title: titleTouched ? current.title : vehicleDocumentTypeLabel(type) }));
            }}
          />
          <Label>Nazwa</Label>
          <TextInput
            value={form.title}
            onChangeText={(title) => {
              setTitleTouched(true);
              setForm((current) => ({ ...current, title }));
            }}
            maxLength={200}
            placeholder={vehicleDocumentTypeLabel(form.type)}
            placeholderTextColor={colors.text.disabled}
            style={kit.input}
          />
          <Label>Numer dokumentu</Label>
          <TextInput
            value={form.number}
            onChangeText={(number) => setForm((current) => ({ ...current, number }))}
            maxLength={120}
            placeholder="np. numer polisy, seria dowodu"
            placeholderTextColor={colors.text.disabled}
            style={kit.input}
          />
          <View style={styles.dateHeading}>
            <Label>Data wydania</Label>
            {form.issued ? (
              <TouchableOpacity onPress={() => setForm((current) => ({ ...current, issued: '' }))}>
                <Text style={kit.link}>Wyczyść</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          <DayField value={form.issued} onChange={(issued) => setForm((current) => ({ ...current, issued }))} placeholder="Nie podano" />
          <View style={styles.dateHeading}>
            <Label>Ważny do</Label>
            {form.expires ? (
              <TouchableOpacity onPress={() => setForm((current) => ({ ...current, expires: '' }))}>
                <Text style={kit.link}>Wyczyść</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          <DayField value={form.expires} onChange={(expires) => setForm((current) => ({ ...current, expires }))} placeholder="Bez terminu" />
          {datesInvalid ? <Text style={styles.errorText}>Data ważności nie może być wcześniejsza niż data wydania.</Text> : null}
          <Label>Opis</Label>
          <TextInput
            value={form.description}
            onChangeText={(description) => setForm((current) => ({ ...current, description }))}
            multiline
            maxLength={4000}
            placeholder="Dodatkowe informacje"
            placeholderTextColor={colors.text.disabled}
            style={[kit.input, kit.multiline]}
          />
          {editor?.mode === 'add' ? (
            <>
              <Label>Strony i pliki</Label>
              <View style={styles.pickers}>
                <SmallButton label={files.length ? 'Kolejna strona' : 'Aparat'} icon="camera" onPress={() => void pickPhotos('camera')} />
                <SmallButton label="Galeria" icon="image" onPress={() => void pickPhotos('library')} />
                <SmallButton label="Pliki" icon="paperclip" onPress={() => void pickFiles()} />
              </View>
              <Text style={styles.hint}>
                Zrób zdjęcie każdej strony (np. obu stron dowodu) — połączą się w jeden PDF w kolejności z listy. PDF, zdjęcia,
                Word i Excel do 25 MB.
              </Text>
              {files.map((file, index) => (
                <View key={file.uri} style={styles.fileRow}>
                  <Text style={styles.meta}>{index + 1}.</Text>
                  <Feather name={file.mimeType.startsWith('image/') ? 'image' : 'file'} size={14} color={colors.primary.gold} />
                  <Text style={[styles.meta, styles.flex]} numberOfLines={1}>{file.name}</Text>
                  <Text style={styles.meta}>{vehicleDocumentSize(file.size)}</Text>
                  <TouchableOpacity
                    onPress={() => moveFile(index, -1)}
                    disabled={index === 0}
                    style={[kit.iconButton, index === 0 && kit.disabled]}
                    accessibilityLabel="Wcześniej"
                  >
                    <Feather name="arrow-up" size={15} color={colors.text.tertiary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => moveFile(index, 1)}
                    disabled={index === files.length - 1}
                    style={[kit.iconButton, index === files.length - 1 && kit.disabled]}
                    accessibilityLabel="Później"
                  >
                    <Feather name="arrow-down" size={15} color={colors.text.tertiary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setFiles((current) => current.filter((item) => item.uri !== file.uri))}
                    style={kit.iconButton}
                    accessibilityLabel={`Usuń ${file.name}`}
                  >
                    <Feather name="x" size={15} color={colors.text.tertiary} />
                  </TouchableOpacity>
                </View>
              ))}
              {files.length > 1 ? (
                mergeable ? (
                  <TouchableOpacity
                    onPress={() => setMergeOn((current) => !current)}
                    style={styles.mergeRow}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: mergeOn }}
                  >
                    <Feather name={mergeOn ? 'check-square' : 'square'} size={18} color={colors.primary.gold} />
                    <View style={styles.flex}>
                      <Text style={styles.title}>Połącz w jeden plik PDF</Text>
                      <Text style={styles.meta}>Bez łączenia każdy plik będzie osobną częścią dokumentu.</Text>
                    </View>
                  </TouchableOpacity>
                ) : (
                  <Text style={styles.hint}>
                    W jeden PDF łączą się tylko zdjęcia JPG/PNG i pliki PDF — te pliki zapiszą się jako części dokumentu.
                  </Text>
                )
              ) : null}
              {tooMany ? (
                <Text style={styles.errorText}>W jednym dokumencie może być najwyżej {VEHICLE_DOCUMENT_MAX_PARTS} plików.</Text>
              ) : null}
            </>
          ) : editor?.mode === 'edit' ? (
            <Text style={styles.hint}>
              Plik: {editor.document.file_name || 'dokument'} — aby podmienić plik, dodaj nowy dokument i usuń ten.
            </Text>
          ) : null}
        </Sheet>
      </NoticeScope>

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
  section: { marginTop: spacing.lg, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border.default, gap: spacing.sm },
  heading: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
  flex: { flex: 1 },
  sectionTitle: {
    fontFamily: 'MBFAtom', textTransform: 'uppercase', color: colors.text.primary, fontSize: typography.fontSizes.md, fontWeight: '400',
  },
  hint: { marginTop: 2, color: colors.text.tertiary, fontSize: 11 },
  loader: { marginVertical: spacing.md },
  errorBox: { padding: spacing.md, borderRadius: borderRadius.md, backgroundColor: `${colors.status.error}15` },
  errorText: { color: colors.status.error, fontSize: typography.fontSizes.xs },
  essentials: { flexDirection: 'row', gap: spacing.sm },
  essential: {
    flex: 1, gap: 4, padding: spacing.sm, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.border.default,
    backgroundColor: colors.background.secondary,
  },
  essentialMissing: { borderColor: `${colors.status.warning}55`, backgroundColor: `${colors.status.warning}10` },
  essentialLabel: { color: colors.text.primary, fontSize: 11 },
  essentialStatus: { fontSize: 10 },
  empty: { color: colors.text.tertiary, fontSize: typography.fontSizes.sm, paddingVertical: spacing.sm },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, borderRadius: borderRadius.md,
    borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.background.secondary,
  },
  icon: {
    width: 34, height: 34, borderRadius: borderRadius.md, alignItems: 'center', justifyContent: 'center',
    backgroundColor: `${colors.primary.gold}15`,
  },
  title: { color: colors.text.primary, fontSize: typography.fontSizes.sm },
  meta: { color: colors.text.tertiary, fontSize: 11 },
  expiry: { marginTop: 2, fontSize: 11, fontWeight: typography.fontWeights.semibold },
  actions: { flexDirection: 'row', gap: 2 },
  dateHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pickers: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  mergeRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, borderRadius: borderRadius.md,
    borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.background.secondary,
  },
  fileRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm, paddingVertical: 4,
    borderRadius: borderRadius.md, backgroundColor: colors.background.secondary,
  },
  previewContainer: { flex: 1, backgroundColor: colors.background.primary },
  previewHeader: {
    height: 60, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16,
    backgroundColor: colors.background.secondary, borderBottomWidth: 1, borderBottomColor: colors.border.default,
  },
  previewTitle: {
    fontFamily: 'MBFAtom', textTransform: 'uppercase', flex: 1, fontSize: 14, color: colors.text.primary, fontWeight: '400', marginRight: 12,
  },
});
