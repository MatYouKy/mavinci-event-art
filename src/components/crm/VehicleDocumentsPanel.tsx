'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  Eye,
  File as FileIcon,
  FileText,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Plus,
  ScanLine,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useDialog } from '@/contexts/DialogContext';
import { useCurrentEmployee } from '@/hooks/useCurrentEmployee';
import FullScreenLoader from '@/components/UI/Loader/CustomModalLoader';
import { ScannerCaptureModal, scanPagesLabel } from '@/components/crm/scanner/ScannerCaptureModal';
import {
  VEHICLE_DOCUMENTS_BUCKET,
  VEHICLE_DOCUMENT_ACCEPT,
  VEHICLE_DOCUMENT_MAX_BYTES,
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
} from '@/lib/CRM/fleet/vehicleDocuments';

/*
 * Karta pojazdu → „Dokumenty” (CRM; na Macu `FleetDocumentsTab`, w telefonie sekcja w szczegółach pojazdu): skany dowodu
 * rejestracyjnego, polis, przeglądów, umów, faktur i gwarancji. Pliki w prywatnym magazynie `vehicle-documents`
 * (`<id pojazdu>/<plik>`, ścieżka w `vehicle_documents.file_url`), otwierane adresem podpisanym. Dodawanie także przez
 * przeciągnięcie plików na zakładkę albo na okno dokumentu i skanerem (`ScannerCaptureModal` — kolejne strony w jeden PDF, jak
 * przy umowach); kilka plików PDF / JPG / PNG łączy się w jeden PDF (strony jednego dokumentu, np. dwie strony dowodu —
 * `vehicleDocumentPdf.ts`), inne pliki zapisują się jako części dokumentu („Dowód rejestracyjny (1/2)”). Dodaje, edytuje i usuwa zarządzanie flotą
 * i administrator, widzi także podgląd floty i kierowca, który ma pojazd — rozstrzyga baza (migracja 20261208100000).
 */

type Uploader = { name: string | null; surname: string | null };

export interface VehicleDocumentRow {
  id: string;
  vehicle_id: string;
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
}

type DocumentForm = {
  type: VehicleDocumentType;
  title: string;
  number: string;
  issued: string;
  expires: string;
  description: string;
};

type Editor = { mode: 'add'; files: File[]; type?: VehicleDocumentType } | { mode: 'edit'; document: VehicleDocumentRow };

const FIELDS =
  'id,vehicle_id,type,title,description,document_number,issue_date,expiry_date,file_url,file_name,file_size,file_type,created_at,' +
  'uploader:employees!vehicle_documents_uploaded_by_fkey(name,surname)';

const EXPIRY_TONE: Record<VehicleDocumentExpiryState, string> = {
  none: 'border-[#e5e4e2]/15 bg-[#e5e4e2]/5 text-[#e5e4e2]/60',
  valid: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  expiring: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  expired: 'border-red-500/30 bg-red-500/10 text-red-300',
};

const uniqueMarker = () => `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
const draggingFiles = (event: React.DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files');
const errorText = (error: unknown, fallback: string) =>
  (error as { message?: string } | null)?.message || fallback;
const uploaderName = (row: VehicleDocumentRow) => {
  const person = Array.isArray(row.uploader) ? row.uploader[0] : row.uploader;
  return [person?.name, person?.surname].filter(Boolean).join(' ');
};
const filesWord = (count: number) => {
  if (count === 1) return 'plik';
  const tens = count % 100;
  return count % 10 >= 2 && count % 10 <= 4 && (tens < 12 || tens > 14) ? 'pliki' : 'plików';
};
const createdDay = (value: string | null) => (value ? vehicleDocumentDay(value.slice(0, 10)) : '');

function KindIcon({ row }: { row: VehicleDocumentRow }) {
  const kind = vehicleDocumentKind(row.file_name || row.file_url, row.file_type);
  const Icon = kind === 'pdf' ? FileText : kind === 'image' ? ImageIcon : FileIcon;
  return (
    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#d3bb73]/15 bg-[#0f1119]">
      <Icon className="h-5 w-5 text-[#d3bb73]" />
    </div>
  );
}

export default function VehicleDocumentsPanel({ vehicleId, canManage }: { vehicleId: string; canManage: boolean }) {
  const { showSnackbar } = useSnackbar();
  const { showConfirm } = useDialog();
  const { employee } = useCurrentEmployee();
  const [documents, setDocuments] = useState<VehicleDocumentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const dropDepth = useRef(0);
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
      console.error('Error loading vehicle documents:', error);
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

  const groups = useMemo(
    () =>
      VEHICLE_DOCUMENT_TYPES.map((option) => ({ option, items: documents.filter((row) => row.type === option.value) })).filter(
        (group) => group.items.length > 0,
      ),
    [documents],
  );
  const essentials = useMemo(() => vehicleEssentialDocuments(documents), [documents]);

  const signedUrl = async (row: VehicleDocumentRow, download: boolean) => {
    const { data, error } = await supabase.storage
      .from(VEHICLE_DOCUMENTS_BUCKET)
      .createSignedUrl(row.file_url, 300, download ? { download: row.file_name || row.title } : undefined);
    if (error || !data?.signedUrl) throw error || new Error('Brak adresu pliku');
    return data.signedUrl;
  };

  const openDocument = async (row: VehicleDocumentRow) => {
    // Okno otwierane od razu (przed pobraniem adresu) — inaczej przeglądarka blokuje je jako wyskakujące.
    const tab = window.open('', '_blank');
    if (!tab) {
      showSnackbar('Przeglądarka zablokowała nowe okno podglądu.', 'warning');
      return;
    }
    tab.opener = null;
    try {
      tab.location.href = await signedUrl(row, false);
    } catch (error) {
      console.error('Error opening vehicle document:', error);
      tab.close();
      showSnackbar('Nie udało się otworzyć dokumentu.', 'error');
    }
  };

  const downloadDocument = async (row: VehicleDocumentRow) => {
    try {
      const link = document.createElement('a');
      link.href = await signedUrl(row, true);
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (error) {
      console.error('Error downloading vehicle document:', error);
      showSnackbar('Nie udało się pobrać dokumentu.', 'error');
    }
  };

  const removeDocument = async (row: VehicleDocumentRow) => {
    const confirmed = await showConfirm({
      title: 'Usuń dokument',
      message: `Usunąć „${row.title}”? Plik zostanie usunięty na stałe.`,
      confirmText: 'Usuń',
    });
    if (!confirmed) return;
    setBusy('Usuwanie dokumentu…');
    try {
      const { data, error } = await supabase.from('vehicle_documents').delete().eq('id', row.id).select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('Nie masz uprawnień do usunięcia tego dokumentu.');
      await supabase.storage.from(VEHICLE_DOCUMENTS_BUCKET).remove([row.file_url]);
      showSnackbar('Dokument został usunięty', 'success');
      await load();
    } catch (error) {
      console.error('Error deleting vehicle document:', error);
      showSnackbar(errorText(error, 'Nie udało się usunąć dokumentu.'), 'error');
    } finally {
      setBusy(null);
    }
  };

  const fields = (form: DocumentForm) => ({
    type: form.type,
    title: form.title.trim().slice(0, 200) || vehicleDocumentTypeLabel(form.type),
    document_number: form.number.trim().slice(0, 120) || null,
    issue_date: form.issued || null,
    expiry_date: form.expires || null,
    description: form.description.trim().slice(0, 4000) || null,
  });

  /**
   * Nowy dokument: pliki połączone w jeden PDF (`merge`) albo każdy plik jako osobna część z tymi samymi danymi; nieudany zapis
   * usuwa wgrany plik.
   */
  const addDocuments = async (form: DocumentForm, selected: File[], merge: boolean) => {
    const problem = selected.map((file) => vehicleDocumentFileProblem(file.name, file.size, file.type)).find(Boolean);
    if (problem) {
      showSnackbar(problem, 'error');
      return false;
    }
    const base = fields(form);
    let files = selected;
    if (merge && selected.length > 1) {
      setBusy(`Łączenie ${selected.length} ${filesWord(selected.length)} w jeden PDF…`);
      try {
        const { mergeVehicleDocumentPdf } = await import('@/lib/CRM/fleet/vehicleDocumentPdf');
        const parts = await Promise.all(
          selected.map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })),
        );
        const bytes = await mergeVehicleDocumentPdf(parts, base.title);
        const merged = new File([new Uint8Array(bytes)], `${base.title}.pdf`, { type: 'application/pdf', lastModified: Date.now() });
        if (merged.size > VEHICLE_DOCUMENT_MAX_BYTES) {
          throw new Error(
            `Połączony plik ma ${vehicleDocumentSize(merged.size)} — limit to 25 MB. Usuń część stron albo zeskanuj je w niższej jakości.`,
          );
        }
        files = [merged];
      } catch (error) {
        setBusy(null);
        console.error('Error merging vehicle document:', error);
        showSnackbar(errorText(error, 'Nie udało się połączyć plików w jeden PDF.'), 'error');
        return false;
      }
    }
    const failures: string[] = [];
    let added = 0;
    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      setBusy(files.length > 1 ? `Przesyłanie ${index + 1}/${files.length}…` : 'Przesyłanie dokumentu…');
      const contentType = vehicleDocumentMime(file.name, file.type) as string;
      const path = vehicleDocumentPath(vehicleId, file.name, uniqueMarker());
      const upload = await supabase.storage.from(VEHICLE_DOCUMENTS_BUCKET).upload(path, file, { contentType, upsert: false });
      if (upload.error) {
        failures.push(`${file.name}: ${upload.error.message}`);
        continue;
      }
      const { error } = await supabase.from('vehicle_documents').insert({
        vehicle_id: vehicleId,
        ...base,
        title: vehicleDocumentPartTitle(base.title, index, files.length),
        file_url: path,
        file_name: file.name.slice(0, 255),
        file_size: file.size,
        file_type: contentType,
        uploaded_by: employee?.id ?? null,
      });
      if (error) {
        await supabase.storage.from(VEHICLE_DOCUMENTS_BUCKET).remove([path]);
        failures.push(`${file.name}: ${error.message}`);
        continue;
      }
      added += 1;
    }
    setBusy(null);
    if (failures.length) {
      console.error('Error adding vehicle documents:', failures);
      showSnackbar(`Nie udało się dodać: ${failures.join('; ')}`, 'error');
    } else {
      showSnackbar(files.length > 1 ? `Dodano ${added} ${filesWord(added)} dokumentu` : 'Dokument został dodany', 'success');
    }
    if (added) await load();
    // Część plików zapisana — okno się zamyka (nieudane pliki wymienia komunikat); nic nie zapisane — zostaje do ponowienia.
    return added > 0 || failures.length === 0;
  };

  const updateDocument = async (row: VehicleDocumentRow, form: DocumentForm) => {
    setBusy('Zapisywanie dokumentu…');
    try {
      const { data, error } = await supabase.from('vehicle_documents').update(fields(form)).eq('id', row.id).select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('Nie masz uprawnień do edycji tego dokumentu.');
      showSnackbar('Dokument został zapisany', 'success');
      await load();
      return true;
    } catch (error) {
      console.error('Error updating vehicle document:', error);
      showSnackbar(errorText(error, 'Nie udało się zapisać dokumentu.'), 'error');
      return false;
    } finally {
      setBusy(null);
    }
  };

  const submitEditor = async (form: DocumentForm, files: File[], merge: boolean) => {
    if (!editor) return false;
    const saved = editor.mode === 'add' ? await addDocuments(form, files, merge) : await updateDocument(editor.document, form);
    if (saved) setEditor(null);
    return saved;
  };

  // Przeciągnięcie plików na zakładkę — okno nowego dokumentu z tymi plikami.
  const dropEnabled = canManage && !editor && !busy;
  const onDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
    if (!dropEnabled || !draggingFiles(event)) return;
    event.preventDefault();
    dropDepth.current += 1;
    setDropActive(true);
  };
  const onDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (!dropEnabled || !draggingFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };
  const onDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    if (!dropEnabled || !draggingFiles(event)) return;
    dropDepth.current = Math.max(0, dropDepth.current - 1);
    if (dropDepth.current === 0) setDropActive(false);
  };
  const onDrop = (event: React.DragEvent<HTMLDivElement>) => {
    if (!dropEnabled || !draggingFiles(event)) return;
    event.preventDefault();
    dropDepth.current = 0;
    setDropActive(false);
    const files = Array.from(event.dataTransfer.files);
    if (files.length) setEditor({ mode: 'add', files });
  };

  return (
    <div
      className="relative space-y-4"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {dropActive && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#d3bb73] bg-[#1c1f33]/95 text-center">
          <Upload className="h-10 w-10 text-[#d3bb73]" />
          <span className="text-base text-[#e5e4e2]">Upuść pliki, aby dodać dokument</span>
          <span className="text-xs text-[#e5e4e2]/50">PDF, zdjęcia, Word i Excel — do 25 MB</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-[#e5e4e2]">Dokumenty</h2>
          <p className="text-sm text-[#e5e4e2]/50">
            Dowód rejestracyjny, polisy, przeglądy, umowy i faktury pojazdu
            {canManage ? ' — możesz też przeciągnąć pliki na tę zakładkę.' : '.'}
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setEditor({ mode: 'add', files: [] })}
            className="flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-[#1c1f33] transition-colors hover:bg-[#d3bb73]/90"
          >
            <Plus className="h-4 w-4" />
            Dodaj dokument
          </button>
        )}
      </div>

      {!loading && !loadError && (
        <div className="grid gap-3 sm:grid-cols-3">
          {essentials.map((item) => {
            const missing = !item.present;
            const tone = missing ? 'border-amber-500/30 bg-amber-500/5' : 'border-[#d3bb73]/10 bg-[#1c1f33]';
            const status = missing ? 'Brak skanu' : item.expiry.label || 'Bez terminu ważności';
            const statusTone = missing
              ? 'text-amber-300'
              : item.expiry.state === 'expired'
                ? 'text-red-300'
                : item.expiry.state === 'expiring'
                  ? 'text-amber-300'
                  : 'text-[#e5e4e2]/60';
            return (
              <div key={item.type} className={`flex items-center gap-3 rounded-lg border p-3 ${tone}`}>
                {missing || item.expiry.state === 'expired' || item.expiry.state === 'expiring' ? (
                  <AlertTriangle className={`h-5 w-5 shrink-0 ${statusTone}`} />
                ) : (
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-300" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm text-[#e5e4e2]">{item.label}</div>
                  <div className={`truncate text-xs ${statusTone}`}>{status}</div>
                </div>
                {missing && canManage && (
                  <button
                    type="button"
                    onClick={() => setEditor({ mode: 'add', files: [], type: item.type })}
                    className="shrink-0 rounded-lg border border-[#d3bb73]/30 px-2.5 py-1 text-xs text-[#d3bb73] hover:bg-[#d3bb73]/10"
                  >
                    Dodaj
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center rounded-lg border border-[#d3bb73]/10 bg-[#1c1f33] p-12">
          <Loader2 className="h-6 w-6 animate-spin text-[#d3bb73]" />
        </div>
      ) : loadError ? (
        <div className="rounded-lg border border-red-500/20 bg-red-500/5 p-6 text-center text-sm text-red-300">
          {loadError}
          <button type="button" onClick={() => void load()} className="ml-3 underline hover:text-red-200">
            Spróbuj ponownie
          </button>
        </div>
      ) : groups.length === 0 ? (
        <div className="rounded-lg border border-[#d3bb73]/10 bg-[#1c1f33] p-12 text-center">
          <FileText className="mx-auto mb-4 h-16 w-16 text-[#e5e4e2]/20" />
          <p className="text-[#e5e4e2]/60">Brak dokumentów pojazdu</p>
          {canManage && (
            <p className="mt-1 text-sm text-[#e5e4e2]/40">Przeciągnij tu skany albo kliknij „Dodaj dokument”.</p>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {groups.map(({ option, items }) => (
            <section key={option.value} className="space-y-2">
              <h3 className="text-sm uppercase tracking-wide text-[#e5e4e2]/50">
                {option.label} <span className="text-[#e5e4e2]/30">({items.length})</span>
              </h3>
              {items.map((row) => {
                const expiry = vehicleDocumentExpiry(row.expiry_date);
                const meta = [
                  row.document_number ? `Nr ${row.document_number}` : '',
                  row.issue_date ? `Wydany ${vehicleDocumentDay(row.issue_date)}` : '',
                  row.file_name || '',
                  vehicleDocumentSize(row.file_size),
                  [uploaderName(row), createdDay(row.created_at)].filter(Boolean).join(', '),
                ].filter(Boolean);
                return (
                  <div
                    key={row.id}
                    className={`flex flex-wrap items-start gap-3 rounded-lg border bg-[#1c1f33] p-4 ${
                      expiry.state === 'expired'
                        ? 'border-red-500/30'
                        : expiry.state === 'expiring'
                          ? 'border-amber-500/30'
                          : 'border-[#d3bb73]/10'
                    }`}
                  >
                    <KindIcon row={row} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void openDocument(row)}
                          className="truncate text-left font-medium text-[#e5e4e2] hover:text-[#d3bb73]"
                          title="Otwórz dokument"
                        >
                          {row.title}
                        </button>
                        {expiry.state !== 'none' && (
                          <span className={`rounded border px-2 py-0.5 text-xs ${EXPIRY_TONE[expiry.state]}`}>
                            {expiry.label}
                          </span>
                        )}
                      </div>
                      {meta.length > 0 && <div className="mt-1 text-xs text-[#e5e4e2]/50">{meta.join(' · ')}</div>}
                      {row.description && (
                        <div className="mt-1 whitespace-pre-line text-sm text-[#e5e4e2]/70">{row.description}</div>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void openDocument(row)}
                        className="rounded-lg p-2 text-[#e5e4e2]/60 transition-colors hover:bg-[#d3bb73]/10 hover:text-[#d3bb73]"
                        title="Podgląd"
                      >
                        <Eye className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void downloadDocument(row)}
                        className="rounded-lg p-2 text-[#e5e4e2]/60 transition-colors hover:bg-[#d3bb73]/10 hover:text-[#d3bb73]"
                        title="Pobierz"
                      >
                        <Download className="h-4 w-4" />
                      </button>
                      {canManage && (
                        <>
                          <button
                            type="button"
                            onClick={() => setEditor({ mode: 'edit', document: row })}
                            className="rounded-lg p-2 text-[#e5e4e2]/60 transition-colors hover:bg-[#d3bb73]/10 hover:text-[#d3bb73]"
                            title="Edytuj"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void removeDocument(row)}
                            className="rounded-lg p-2 text-red-400 transition-colors hover:bg-red-500/10 hover:text-red-300"
                            title="Usuń"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      )}

      {editor && (
        <VehicleDocumentEditor
          editor={editor}
          busy={Boolean(busy)}
          onClose={() => setEditor(null)}
          onSubmit={submitEditor}
        />
      )}

      <FullScreenLoader show={Boolean(busy)} title="Dokumenty pojazdu" description={busy || ''} />
    </div>
  );
}

function initialForm(editor: Editor): DocumentForm {
  if (editor.mode === 'edit') {
    const row = editor.document;
    const type = VEHICLE_DOCUMENT_TYPES.find((option) => option.value === row.type)?.value ?? 'other';
    return {
      type,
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

const INPUT_CLASS =
  'w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-3 py-2 text-sm text-[#e5e4e2] placeholder:text-[#e5e4e2]/30 focus:border-[#d3bb73]/60 focus:outline-none';

/** Plik nowego dokumentu: wybrany, przeciągnięty albo zeskanowany (skan — kilka stron w jednym PDF). */
type PendingFile = { id: string; file: File; scannedPages?: number };

let pendingCounter = 0;
const pendingId = () => `${Date.now()}-${(pendingCounter += 1)}`;

/**
 * Okno nowego dokumentu (pliki: wybór, przeciągnięcie albo skaner — jak przy fakturach i umowach, kilka stron w jeden PDF)
 * i edycji opisu dokumentu (plik bez zmian). Kilka plików PDF / JPG / PNG łączy się domyślnie w jeden PDF w kolejności z listy
 * (strony jednego dokumentu, np. dwie strony dowodu); pliki Word/Excel zapisują się jako osobne części dokumentu.
 */
function VehicleDocumentEditor({
  editor,
  busy,
  onClose,
  onSubmit,
}: {
  editor: Editor;
  busy: boolean;
  onClose: () => void;
  onSubmit: (form: DocumentForm, files: File[], merge: boolean) => Promise<boolean>;
}) {
  const { showSnackbar } = useSnackbar();
  const [form, setForm] = useState<DocumentForm>(() => initialForm(editor));
  const [titleTouched, setTitleTouched] = useState(editor.mode === 'edit');
  const [files, setFiles] = useState<PendingFile[]>(() =>
    editor.mode === 'add' ? editor.files.map((file) => ({ id: pendingId(), file })) : [],
  );
  const [merge, setMerge] = useState(true);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [dropActive, setDropActive] = useState(false);
  const dropDepth = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const adding = editor.mode === 'add';
  const option = VEHICLE_DOCUMENT_TYPES.find((entry) => entry.value === form.type);
  const datesInvalid = Boolean(form.issued && form.expires && form.expires < form.issued);
  const mergeable = files.length > 1 && files.every((item) => vehicleDocumentMergeable(item.file.name, item.file.type));
  const merging = mergeable && merge;
  const tooMany = files.length > VEHICLE_DOCUMENT_MAX_PARTS;
  const canSubmit = !busy && !datesInvalid && !tooMany && (!adding || files.length > 0);
  const totalBytes = files.reduce((sum, item) => sum + item.file.size, 0);

  const addFiles = (incoming: File[], scannedPages?: number) => {
    const accepted: PendingFile[] = [];
    for (const file of incoming) {
      const problem = vehicleDocumentFileProblem(file.name, file.size, file.type);
      if (problem) showSnackbar(problem, 'error');
      else accepted.push({ id: pendingId(), file, scannedPages });
    }
    if (accepted.length) setFiles((current) => [...current, ...accepted]);
  };

  const move = (index: number, offset: number) => {
    setFiles((current) => {
      const target = index + offset;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const changeType = (type: VehicleDocumentType) => {
    setForm((current) => ({ ...current, type, title: titleTouched ? current.title : vehicleDocumentTypeLabel(type) }));
  };

  const dropEnabled = adding && !busy && !scannerOpen;
  const onDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
    if (!dropEnabled || !draggingFiles(event)) return;
    event.preventDefault();
    dropDepth.current += 1;
    setDropActive(true);
  };
  const onDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (!draggingFiles(event)) return;
    // Także poza strefą plików — upuszczony plik nie otwiera się w karcie przeglądarki.
    event.preventDefault();
    event.dataTransfer.dropEffect = dropEnabled ? 'copy' : 'none';
  };
  const onDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    if (!dropEnabled || !draggingFiles(event)) return;
    dropDepth.current = Math.max(0, dropDepth.current - 1);
    if (dropDepth.current === 0) setDropActive(false);
  };
  const onDrop = (event: React.DragEvent<HTMLDivElement>) => {
    if (!draggingFiles(event)) return;
    event.preventDefault();
    event.stopPropagation();
    dropDepth.current = 0;
    setDropActive(false);
    if (dropEnabled) addFiles(Array.from(event.dataTransfer.files));
  };

  const submit = async () => {
    if (!canSubmit) return;
    await onSubmit(form, files.map((item) => item.file), merging);
  };

  const submitLabel = !adding
    ? 'Zapisz'
    : files.length > 1
      ? merging
        ? `Dodaj (${files.length} ${filesWord(files.length)} w jednym PDF)`
        : `Dodaj (${files.length} ${filesWord(files.length)})`
      : 'Dodaj dokument';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div className="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#d3bb73]/20 bg-[#1c1f33] shadow-xl">
        {dropActive && (
          <div className="pointer-events-none absolute inset-2 z-20 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#d3bb73] bg-[#1c1f33]/95 text-center">
            <Upload className="h-10 w-10 text-[#d3bb73]" />
            <span className="text-base text-[#e5e4e2]">Upuść pliki, aby je dołączyć</span>
          </div>
        )}
        <div className="flex items-center justify-between border-b border-[#d3bb73]/10 p-5">
          <h3 className="text-lg font-medium text-[#e5e4e2]">{adding ? 'Dodaj dokument pojazdu' : 'Edytuj dokument'}</h3>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-lg p-2 text-[#e5e4e2]/60 hover:bg-[#0f1119] hover:text-[#e5e4e2] disabled:opacity-40"
            aria-label="Zamknij"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm text-[#e5e4e2]/80">
              Rodzaj dokumentu *
              <select
                value={form.type}
                onChange={(event) => changeType(event.target.value as VehicleDocumentType)}
                className={`mt-1 ${INPUT_CLASS}`}
              >
                {VEHICLE_DOCUMENT_TYPES.map((entry) => (
                  <option key={entry.value} value={entry.value}>
                    {entry.label}
                  </option>
                ))}
              </select>
              {option?.hint && <span className="mt-1 block text-xs text-[#e5e4e2]/40">{option.hint}</span>}
            </label>
            <label className="block text-sm text-[#e5e4e2]/80">
              Nazwa *
              <input
                value={form.title}
                onChange={(event) => {
                  setTitleTouched(true);
                  setForm({ ...form, title: event.target.value });
                }}
                maxLength={200}
                placeholder={vehicleDocumentTypeLabel(form.type)}
                className={`mt-1 ${INPUT_CLASS}`}
              />
            </label>
            <label className="block text-sm text-[#e5e4e2]/80">
              Numer dokumentu
              <input
                value={form.number}
                onChange={(event) => setForm({ ...form, number: event.target.value })}
                maxLength={120}
                placeholder="np. numer polisy, seria dowodu"
                className={`mt-1 ${INPUT_CLASS}`}
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm text-[#e5e4e2]/80">
                Data wydania
                <input
                  type="date"
                  value={form.issued}
                  onChange={(event) => setForm({ ...form, issued: event.target.value })}
                  className={`mt-1 ${INPUT_CLASS}`}
                />
              </label>
              <label className="block text-sm text-[#e5e4e2]/80">
                Ważny do
                <input
                  type="date"
                  value={form.expires}
                  min={form.issued || undefined}
                  onChange={(event) => setForm({ ...form, expires: event.target.value })}
                  className={`mt-1 ${INPUT_CLASS}`}
                />
              </label>
            </div>
          </div>
          {datesInvalid && (
            <p className="text-xs text-red-300">Data ważności nie może być wcześniejsza niż data wydania.</p>
          )}
          <label className="block text-sm text-[#e5e4e2]/80">
            Opis
            <textarea
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
              rows={3}
              maxLength={4000}
              placeholder="Dodatkowe informacje, np. zakres polisy, uwagi z przeglądu"
              className={`mt-1 resize-y ${INPUT_CLASS}`}
            />
          </label>

          {adding ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm text-[#e5e4e2]/80">Pliki i strony *</span>
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  disabled={busy}
                  className="flex items-center gap-2 rounded-lg border border-[#d3bb73]/30 px-3 py-1.5 text-sm text-[#d3bb73] transition-colors hover:bg-[#d3bb73]/10 disabled:opacity-40"
                >
                  <ScanLine className="h-4 w-4" />
                  {files.length ? 'Zeskanuj kolejne strony' : 'Skanuj'}
                </button>
              </div>
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                disabled={busy}
                className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed border-[#d3bb73]/25 px-4 py-5 text-center text-sm text-[#e5e4e2]/60 transition-colors hover:border-[#d3bb73]/50 hover:bg-[#d3bb73]/5 disabled:opacity-40"
              >
                <Upload className="h-7 w-7 text-[#d3bb73]/70" />
                {files.length ? 'Dodaj kolejne strony — przeciągnij pliki albo kliknij' : 'Przeciągnij tu skany albo kliknij, aby wybrać pliki'}
                <span className="text-xs text-[#e5e4e2]/40">
                  PDF, zdjęcia, Word i Excel do 25 MB. Skaner łączy kolejne strony w jeden PDF; kilka plików PDF lub zdjęć też
                  połączy się w jeden dokument w kolejności z listy.
                </span>
              </button>
              <input
                ref={inputRef}
                type="file"
                multiple
                accept={VEHICLE_DOCUMENT_ACCEPT}
                className="hidden"
                onChange={(event) => {
                  addFiles(Array.from(event.target.files || []));
                  event.target.value = '';
                }}
              />
              {files.length > 0 && (
                <ul className="space-y-1.5">
                  {files.map((item, index) => (
                    <li
                      key={item.id}
                      className="flex items-center gap-2 rounded-lg border border-[#d3bb73]/10 bg-[#0f1119] px-3 py-2 text-sm"
                    >
                      <span className="w-6 shrink-0 text-center text-xs text-[#e5e4e2]/40">{index + 1}.</span>
                      {item.scannedPages ? (
                        <ScanLine className="h-4 w-4 shrink-0 text-[#d3bb73]" />
                      ) : (
                        <FileText className="h-4 w-4 shrink-0 text-[#d3bb73]" />
                      )}
                      <span className="min-w-0 flex-1 truncate text-[#e5e4e2]">
                        {item.scannedPages ? `Skan — ${scanPagesLabel(item.scannedPages)}` : item.file.name}
                      </span>
                      <span className="shrink-0 text-xs text-[#e5e4e2]/40">{vehicleDocumentSize(item.file.size)}</span>
                      <button
                        type="button"
                        onClick={() => move(index, -1)}
                        disabled={busy || index === 0}
                        className="shrink-0 rounded p-1 text-[#e5e4e2]/50 hover:bg-[#d3bb73]/10 hover:text-[#d3bb73] disabled:opacity-30"
                        aria-label="Wcześniej"
                        title="Wcześniej"
                      >
                        <ArrowUp className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => move(index, 1)}
                        disabled={busy || index === files.length - 1}
                        className="shrink-0 rounded p-1 text-[#e5e4e2]/50 hover:bg-[#d3bb73]/10 hover:text-[#d3bb73] disabled:opacity-30"
                        aria-label="Później"
                        title="Później"
                      >
                        <ArrowDown className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setFiles((current) => current.filter((entry) => entry.id !== item.id))}
                        disabled={busy}
                        className="shrink-0 rounded p-1 text-[#e5e4e2]/50 hover:bg-red-500/10 hover:text-red-300"
                        aria-label={`Usuń ${item.file.name}`}
                        title="Usuń z listy"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {files.length > 1 &&
                (mergeable ? (
                  <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-[#d3bb73]/10 bg-[#0f1119] px-3 py-2 text-sm text-[#e5e4e2]/80">
                    <input
                      type="checkbox"
                      checked={merge}
                      onChange={(event) => setMerge(event.target.checked)}
                      className="mt-0.5 accent-[#d3bb73]"
                    />
                    <span>
                      Połącz w jeden plik PDF
                      <span className="block text-xs text-[#e5e4e2]/40">
                        Strony w kolejności z listy ({vehicleDocumentSize(totalBytes)}). Bez łączenia każdy plik będzie osobną
                        częścią dokumentu.
                      </span>
                    </span>
                  </label>
                ) : (
                  <p className="text-xs text-[#e5e4e2]/40">
                    W jeden PDF łączą się tylko pliki PDF i zdjęcia JPG/PNG — te pliki zapiszą się jako części dokumentu
                    („{form.title || vehicleDocumentTypeLabel(form.type)} (1/{files.length})”…).
                  </p>
                ))}
              {tooMany && (
                <p className="text-xs text-red-300">W jednym dokumencie może być najwyżej {VEHICLE_DOCUMENT_MAX_PARTS} plików.</p>
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-[#d3bb73]/10 bg-[#0f1119] px-3 py-2 text-xs text-[#e5e4e2]/50">
              Plik: {editor.document.file_name || 'dokument'} — aby podmienić plik, dodaj nowy dokument i usuń ten.
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-[#d3bb73]/10 p-5">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-lg bg-[#e5e4e2]/10 px-5 py-2 text-sm text-[#e5e4e2] hover:bg-[#e5e4e2]/20 disabled:opacity-40"
          >
            Anuluj
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={!canSubmit}
            className="rounded-lg bg-[#d3bb73] px-5 py-2 text-sm font-medium text-[#1c1f33] hover:bg-[#d3bb73]/90 disabled:opacity-40"
          >
            {submitLabel}
          </button>
        </div>
      </div>

      {scannerOpen && (
        <ScannerCaptureModal
          open
          multiPage
          title="Skanuj dokument pojazdu"
          intro="Połóż pierwszą stronę na szybie (albo cały dokument w podajniku) i kliknij „Skanuj pierwszą stronę”, potem „Dodaj stronę” dla kolejnych — np. obie strony dowodu rejestracyjnego. „Zakończ” połączy strony w jeden PDF dołączony do dokumentu."
          fileName={`skan-${form.type}`}
          maxBytes={VEHICLE_DOCUMENT_MAX_BYTES}
          layerClassName="z-[60]"
          onClose={() => setScannerOpen(false)}
          onScanned={(file, pages) => {
            setScannerOpen(false);
            addFiles([file], pages ?? 1);
          }}
        />
      )}
    </div>
  );
}
