'use client';

import { useEffect, useState } from 'react';
import { CheckSquare, ChevronRight, FileText, Folder, HardDrive, Loader2, RefreshCw, Square, X } from 'lucide-react';
import {
  formatMailAttachmentSize,
  mailAttachmentsProblem,
  type MailAttachmentFile,
  type MailAttachmentListing,
} from '@/lib/CRM/messages/mailAttachments';
import { browseMailAttachments, downloadMailAttachment, mailFilesSize } from './mailAttachmentFiles';

/*
 * „Dodaj z Dysku” / „Z plików eventu” w oknach wysyłki (jak `MailDrivePickerSheet` na Macu): foldery działów Dysku, do których
 * pracownik ma dostęp, zaznaczanie plików w kilku folderach, „Dołącz” — pliki pobierane do przeglądarki i dołączane jak pliki
 * z komputera (z postępem). Limit liczby i rozmiaru liczony razem z już dołączonymi plikami.
 */

type Props = {
  /** Folder na start: `` (Dysk) albo `event:<id>` (pliki eventu). */
  startNode?: string;
  /** Event okna wysyłki — skrót „Pliki tego eventu” w Dysku. */
  eventId?: string | null;
  current: File[];
  onClose: () => void;
  onPick: (files: File[]) => void;
};

export default function MailDrivePicker({ startNode = '', eventId, current, onClose, onPick }: Props) {
  const [node, setNode] = useState(startNode);
  const [listing, setListing] = useState<MailAttachmentListing | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<MailAttachmentFile[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    browseMailAttachments(node, eventId)
      .then((data) => { if (!cancelled) setListing(data); })
      .catch((failure: unknown) => { if (!cancelled) setError(failure instanceof Error ? failure.message : 'Nie udało się otworzyć folderu.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [node, eventId, reload]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !progress) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, progress]);

  const selectedBytes = selected.reduce((total, file) => total + (file.size || 0), 0);
  const problem = mailAttachmentsProblem(current.length + selected.length, mailFilesSize(current) + selectedBytes);
  const busy = progress !== null;

  const toggle = (file: MailAttachmentFile) => setSelected((list) => (list.some((entry) => entry.id === file.id)
    ? list.filter((entry) => entry.id !== file.id)
    : [...list, file]));

  const attach = async () => {
    if (!selected.length || busy || problem) return;
    setError('');
    setProgress({ done: 0, total: selected.length });
    try {
      const files: File[] = [];
      for (const [index, file] of selected.entries()) {
        files.push(await downloadMailAttachment(file.id));
        setProgress({ done: index + 1, total: selected.length });
      }
      onPick(files);
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Nie udało się pobrać plików.');
    } finally {
      setProgress(null);
    }
  };

  const crumbs = listing ? [...listing.path, { id: listing.node, name: listing.title }] : [];

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Dodaj z Dysku">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#d3bb73]/20 bg-[#1c1f33]">
        <div className="flex items-center justify-between border-b border-[#d3bb73]/20 px-5 py-4">
          <div className="flex items-center gap-2">
            <HardDrive className="h-5 w-5 text-[#d3bb73]" />
            <h3 className="text-lg font-light uppercase text-[#e5e4e2]">Dodaj z Dysku</h3>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Zamknij" className="rounded-lg p-2 text-[#e5e4e2]/60 hover:bg-[#d3bb73]/10 hover:text-[#e5e4e2] disabled:opacity-40">
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex flex-wrap items-center gap-1 border-b border-[#d3bb73]/10 px-5 py-2 text-sm" aria-label="Ścieżka">
          {crumbs.length === 0 ? <span className="text-[#e5e4e2]/50">Dysk</span> : crumbs.map((crumb, index) => (
            <span key={`${crumb.id}-${index}`} className="flex items-center gap-1">
              {index > 0 && <ChevronRight className="h-3.5 w-3.5 text-[#e5e4e2]/30" />}
              <button type="button" disabled={busy || index === crumbs.length - 1} onClick={() => setNode(crumb.id)}
                className={`max-w-[14rem] truncate rounded px-1 ${index === crumbs.length - 1 ? 'text-[#d3bb73]' : 'text-[#e5e4e2]/60 hover:text-[#e5e4e2]'}`}>
                {crumb.name}
              </button>
            </span>
          ))}
        </nav>

        <div className="min-h-[18rem] flex-1 overflow-y-auto px-3 py-2">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-[#e5e4e2]/60"><Loader2 className="h-4 w-4 animate-spin text-[#d3bb73]" />Wczytywanie…</div>
          ) : error && !listing ? (
            <div className="space-y-3 py-12 text-center text-sm text-red-300">
              <p>{error}</p>
              <button type="button" onClick={() => setReload((value) => value + 1)} className="inline-flex items-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-[#d3bb73]"><RefreshCw className="h-4 w-4" />Spróbuj ponownie</button>
            </div>
          ) : listing && !listing.folders.length && !listing.files.length ? (
            <p className="py-16 text-center text-sm text-[#e5e4e2]/50">Ten folder jest pusty.</p>
          ) : listing ? (
            <ul className="space-y-0.5">
              {listing.folders.map((folder) => (
                <li key={folder.id}>
                  <button type="button" disabled={busy} onClick={() => setNode(folder.id)}
                    className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-[#d3bb73]/10 disabled:opacity-50">
                    <Folder className="h-4 w-4 shrink-0 text-[#d3bb73]" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-[#e5e4e2]">{folder.name}</span>
                      {folder.detail && <span className="block truncate text-xs text-[#e5e4e2]/45">{folder.detail}</span>}
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[#e5e4e2]/30" />
                  </button>
                </li>
              ))}
              {listing.files.map((file) => {
                const checked = selected.some((entry) => entry.id === file.id);
                return (
                  <li key={file.id}>
                    <button type="button" disabled={busy} onClick={() => toggle(file)} aria-pressed={checked}
                      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left disabled:opacity-50 ${checked ? 'bg-[#d3bb73]/15' : 'hover:bg-white/5'}`}>
                      {checked ? <CheckSquare className="h-4 w-4 shrink-0 text-[#d3bb73]" /> : <Square className="h-4 w-4 shrink-0 text-[#e5e4e2]/40" />}
                      <FileText className="h-4 w-4 shrink-0 text-[#e5e4e2]/50" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-[#e5e4e2]">{file.name}</span>
                        {file.detail && <span className="block truncate text-xs text-[#e5e4e2]/45">{file.detail}</span>}
                      </span>
                      <span className="shrink-0 text-xs tabular-nums text-[#e5e4e2]/45">{formatMailAttachmentSize(file.size)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
          {listing?.note && <p className="px-3 py-2 text-xs text-[#e5e4e2]/50">{listing.note}</p>}
        </div>

        <div className="space-y-2 border-t border-[#d3bb73]/20 px-5 py-4">
          {error && listing && <p className="text-sm text-red-300">{error}</p>}
          {problem && <p className="text-sm text-amber-300">{problem}</p>}
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-[#e5e4e2]/55">
              {progress ? `Pobieranie ${progress.done + (progress.done < progress.total ? 1 : 0)} z ${progress.total}…`
                : selected.length ? `Zaznaczono: ${selected.length}${selectedBytes ? ` · ${formatMailAttachmentSize(selectedBytes)}` : ''}` : 'Zaznacz pliki — także w kilku folderach.'}
            </p>
            <div className="flex items-center gap-2">
              <button type="button" onClick={onClose} disabled={busy} className="rounded-lg px-4 py-2 text-sm text-[#e5e4e2]/80 hover:bg-[#d3bb73]/10 disabled:opacity-50">Anuluj</button>
              <button type="button" onClick={() => void attach()} disabled={busy || !selected.length || Boolean(problem)}
                className="flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-sm font-medium text-[#1c1f33] hover:bg-[#d3bb73]/90 disabled:opacity-50">
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                {selected.length ? `Dołącz (${selected.length})` : 'Dołącz'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
