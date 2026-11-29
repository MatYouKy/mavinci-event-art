'use client';

import { useRef, useState, type ReactNode } from 'react';
import { CalendarDays, FileText, HardDrive, Monitor, Paperclip, X } from 'lucide-react';
import { MAIL_ATTACHMENT_LIMITS, formatMailAttachmentSize } from '@/lib/CRM/messages/mailAttachments';
import MailDrivePicker from './MailDrivePicker';
import { addMailFiles, draggingMailFiles, droppedMailFiles, mailFilesProblem, mailFilesSize } from './mailAttachmentFiles';

/*
 * Załączniki w oknach wysyłki CRM (oferta, umowa, agenda i Karta Weselna, kalkulacja, faktura, nowa wiadomość, korespondencja
 * eventu, zapytanie) — jak `MailAttachmentsSection` na Macu: „Z komputera” (wybór albo przeciągnięcie plików — na to pole albo
 * na całe okno wiadomości, `UnifiedEmailComposer`), „Z plików eventu” (gdy okno dotyczy eventu) i „Z Dysku”. Lista z rozmiarami,
 * usuwanie, limit liczby i łącznego rozmiaru (`MAIL_ATTACHMENT_LIMITS`; dokument okna, np. PDF oferty, jest poza limitem).
 */

type Props = {
  files: File[];
  onChange: (files: File[]) => void;
  /** Event okna wysyłki — przycisk „Z plików eventu” i skrót w Dysku. */
  eventId?: string | null;
  disabled?: boolean;
  /** Komunikat po dodaniu (pominięte foldery, limit) — ustawiany także przez upuszczenie na całe okno. */
  note?: string | null;
  onNote?: (note: string | null) => void;
  /** Dodatkowe objaśnienie pod nagłówkiem (np. „PDF oferty zostanie dołączony zawsze”). */
  hint?: ReactNode;
};

export default function EmailAttachmentsField({ files, onChange, eventId, disabled = false, note, onNote, hint }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [picker, setPicker] = useState<'' | 'event' | null>(null);
  const [dragging, setDragging] = useState(false);
  const [ownNote, setOwnNote] = useState<string | null>(null);
  const shownNote = onNote ? note ?? null : ownNote;
  const setNote = (value: string | null) => (onNote ? onNote(value) : setOwnNote(value));
  const problem = mailFilesProblem(files);
  const total = mailFilesSize(files);

  const add = (incoming: File[], skippedFolders = 0) => {
    const result = addMailFiles(files, incoming, skippedFolders);
    onChange(result.files);
    setNote(result.note);
  };

  return (
    <div
      className={`rounded-lg border p-4 transition-colors ${dragging ? 'border-[#d3bb73] bg-[#d3bb73]/10' : 'border-[#d3bb73]/20 bg-[#0a0d1a]'}`}
      onDragOver={(event) => {
        if (disabled || !draggingMailFiles(event.dataTransfer)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        if (disabled || !draggingMailFiles(event.dataTransfer)) return;
        event.preventDefault();
        // Okno wiadomości (`UnifiedEmailComposer`) nie dodaje tych plików drugi raz.
        event.stopPropagation();
        setDragging(false);
        const dropped = droppedMailFiles(event.dataTransfer);
        add(dropped.files, dropped.skippedFolders);
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <Paperclip className="mt-0.5 h-4 w-4 shrink-0 text-[#d3bb73]" />
          <div>
            <p className="text-sm font-medium text-[#e5e4e2]">Załączniki</p>
            <p className="mt-1 text-xs text-[#e5e4e2]/50">
              {files.length
                ? `${files.length} ${files.length === 1 ? 'plik' : files.length < 5 ? 'pliki' : 'plików'} · ${formatMailAttachmentSize(total) || '0 B'} z ${formatMailAttachmentSize(MAIL_ATTACHMENT_LIMITS.totalBytes)}`
                : `Przeciągnij pliki z komputera na okno wiadomości albo wybierz je — do ${MAIL_ATTACHMENT_LIMITS.files} plików, łącznie ${formatMailAttachmentSize(MAIL_ATTACHMENT_LIMITS.totalBytes)}.`}
            </p>
            {hint}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={disabled} onClick={() => input.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#d3bb73]/25 px-3 py-1.5 text-xs text-[#d3bb73] hover:bg-[#d3bb73]/10 disabled:opacity-50">
            <Monitor className="h-3.5 w-3.5" />Z komputera
          </button>
          {eventId && (
            <button type="button" disabled={disabled} onClick={() => setPicker('event')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#d3bb73]/25 px-3 py-1.5 text-xs text-[#d3bb73] hover:bg-[#d3bb73]/10 disabled:opacity-50">
              <CalendarDays className="h-3.5 w-3.5" />Z plików eventu
            </button>
          )}
          <button type="button" disabled={disabled} onClick={() => setPicker('')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#d3bb73]/25 px-3 py-1.5 text-xs text-[#d3bb73] hover:bg-[#d3bb73]/10 disabled:opacity-50">
            <HardDrive className="h-3.5 w-3.5" />Z Dysku
          </button>
          <input ref={input} type="file" multiple className="hidden" onChange={(event) => {
            add(Array.from(event.target.files || []));
            event.target.value = '';
          }} />
        </div>
      </div>

      {files.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {files.map((file, index) => (
            <li key={`${file.name}-${file.size}-${index}`} className="flex max-w-full items-center gap-2 rounded-full border border-[#d3bb73]/15 bg-[#1c1f33] py-1 pl-3 pr-1 text-xs">
              <FileText className="h-3.5 w-3.5 shrink-0 text-[#d3bb73]" />
              <span className="max-w-[16rem] truncate text-[#e5e4e2]" title={file.name}>{file.name}</span>
              <span className="shrink-0 tabular-nums text-[#e5e4e2]/45">{formatMailAttachmentSize(file.size)}</span>
              <button type="button" disabled={disabled} aria-label={`Usuń załącznik ${file.name}`}
                onClick={() => { onChange(files.filter((_, position) => position !== index)); setNote(null); }}
                className="rounded-full p-1 text-[#e5e4e2]/50 hover:bg-white/10 hover:text-red-300 disabled:opacity-40">
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className={`mt-3 rounded-lg border border-dashed px-3 py-4 text-center text-xs ${dragging ? 'border-[#d3bb73] text-[#d3bb73]' : 'border-[#d3bb73]/20 text-[#e5e4e2]/40'}`}>
          Upuść pliki tutaj
        </div>
      )}
      {shownNote && <p className="mt-2 text-xs text-amber-300">{shownNote}</p>}
      {problem && <p className="mt-2 text-xs text-red-300">{problem}</p>}

      {picker !== null && (
        <MailDrivePicker
          startNode={picker === 'event' && eventId ? `event:${eventId}` : ''}
          eventId={eventId}
          current={files}
          onClose={() => setPicker(null)}
          onPick={(picked) => add(picked)}
        />
      )}
    </div>
  );
}
