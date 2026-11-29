import { supabase } from '@/lib/supabase/browser';
import {
  MAIL_ATTACHMENT_LIMITS,
  mailAttachmentName,
  mailAttachmentsProblem,
  type MailAttachmentLink,
  type MailAttachmentListing,
  type MailRelayAttachment,
} from '@/lib/CRM/messages/mailAttachments';

/*
 * Załączniki okien wysyłki w CRM: pliki z komputera i z Dysku jako `File` (plik z Dysku pobierany przez podpisany adres przy
 * dodaniu — potem jest jak plik z komputera), zamiana na załączniki funkcji poczty (base64) i limity
 * (`MAIL_ATTACHMENT_LIMITS`). Okno „Dodaj z Dysku” — `/bridge/native/v1/mail-attachments` (to samo API co Mac).
 */

const ENDPOINT = '/bridge/native/v1/mail-attachments';

async function get<T>(params: Record<string, string | null | undefined>): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sesja wygasła. Zaloguj się ponownie.');
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const response = await fetch(`${ENDPOINT}?${query.toString()}`, {
    headers: { Authorization: `Bearer ${token}`, 'x-mavinci-client': 'web' },
    cache: 'no-store',
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error || 'Nie udało się otworzyć plików.');
  return body as T;
}

export const browseMailAttachments = (node: string, eventId?: string | null) =>
  get<MailAttachmentListing>({ op: 'browse', node, event: eventId || null });

/** Plik z Dysku pobrany do przeglądarki (jak plik z komputera). */
export async function downloadMailAttachment(id: string): Promise<File> {
  const link = await get<MailAttachmentLink>({ op: 'link', id });
  const response = await fetch(link.url).catch(() => null);
  if (!response?.ok) throw new Error(`Nie udało się pobrać pliku „${link.name}”.`);
  const blob = await response.blob();
  return new File([blob], mailAttachmentName(link.name), { type: link.mime || blob.type || 'application/octet-stream' });
}

export const mailFilesSize = (files: File[]) => files.reduce((total, file) => total + (file.size || 0), 0);

/** Komunikat, gdy dodatkowe załączniki przekraczają limit (`null` — można wysłać). */
export const mailFilesProblem = (files: File[]) => mailAttachmentsProblem(files.length, mailFilesSize(files));

const sameFile = (a: File, b: File) => a.name === b.name && a.size === b.size;

/**
 * Dodanie plików do listy: bez powtórzeń (ta sama nazwa i rozmiar), najwyżej `MAIL_ATTACHMENT_LIMITS.files`; `note` — co
 * pominięto (foldery, nadmiar plików).
 */
export function addMailFiles(current: File[], incoming: File[], skippedFolders = 0): { files: File[]; note: string | null } {
  const next = [...current];
  let duplicates = 0;
  let overflow = 0;
  for (const file of incoming) {
    if (next.some((existing) => sameFile(existing, file))) { duplicates += 1; continue; }
    if (next.length >= MAIL_ATTACHMENT_LIMITS.files) { overflow += 1; continue; }
    next.push(file);
  }
  const notes: string[] = [];
  if (skippedFolders) notes.push('Foldery nie są dołączane — przeciągnij pliki z ich wnętrza.');
  if (overflow) notes.push(`Pominięto ${overflow} ${overflow === 1 ? 'plik' : 'plików'} — limit to ${MAIL_ATTACHMENT_LIMITS.files} załączników.`);
  if (duplicates && !notes.length) notes.push(duplicates === 1 ? 'Ten plik jest już dołączony.' : 'Te pliki są już dołączone.');
  return { files: next, note: notes.join(' ') || null };
}

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || '').split(',').pop() || '');
    reader.onerror = () => reject(new Error(`Nie udało się odczytać pliku „${file.name}”.`));
    reader.readAsDataURL(file);
  });
}

/** Pliki jako załączniki funkcji poczty (base64, zawsze jako załącznik); limit sprawdzany przed odczytem. */
export async function filesToMailAttachments(files: File[]): Promise<MailRelayAttachment[]> {
  const problem = mailFilesProblem(files);
  if (problem) throw new Error(problem);
  const result: MailRelayAttachment[] = [];
  for (const file of files) {
    result.push({
      filename: mailAttachmentName(file.name),
      content: await readBase64(file),
      contentType: file.type || 'application/octet-stream',
      contentDisposition: 'attachment',
    });
  }
  return result;
}

/**
 * Pliki upuszczone na okno: `DataTransfer` z Findera albo Eksploratora (foldery — pominięte i policzone, bo przeglądarka
 * podaje je jako puste „pliki”).
 */
export function droppedMailFiles(transfer: DataTransfer | null): { files: File[]; skippedFolders: number } {
  if (!transfer) return { files: [], skippedFolders: 0 };
  const files: File[] = [];
  let skippedFolders = 0;
  const items = Array.from(transfer.items || []);
  if (items.length) {
    for (const item of items) {
      if (item.kind !== 'file') continue;
      const entry = typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null;
      if (entry?.isDirectory) { skippedFolders += 1; continue; }
      const file = item.getAsFile();
      if (file) files.push(file);
    }
    return { files, skippedFolders };
  }
  return { files: Array.from(transfer.files || []), skippedFolders };
}

/** Czy przeciągane są pliki (a nie np. zaznaczony tekst). */
export const draggingMailFiles = (transfer: DataTransfer | null) => Array.from(transfer?.types || []).includes('Files');
