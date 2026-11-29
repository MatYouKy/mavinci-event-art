/*
 * Załączniki wiadomości w oknach wysyłki (oferta, umowa, agenda i Karta Weselna, kalkulacja, faktura i przypomnienie, nowa
 * wiadomość, korespondencja eventu, zapytanie) — CRM (`EmailAttachmentsField`) i Mac (`Messages/MailAttachments.swift`): pliki
 * z komputera (przeciągnij i upuść albo wybór) oraz z Dysku (Eventy — także „Pliki tego eventu”, Materiały, Oferty, Kalkulacje,
 * Umowy, Magazyn, Pracownicy, Finanse; serwer: `src/lib/native/mailAttachments.ts`, `/bridge/native/v1/mail-attachments`).
 * Treść plików idzie w wiadomości jak dotąd (base64 do funkcji poczty); dokument okna (PDF oferty, umowy…) jest poza limitem.
 * Bez importów — wspólne dla przeglądarki i serwera.
 */

/** Dodatkowe załączniki jednej wiadomości: liczba plików i łączny rozmiar (dokument okna, np. PDF oferty, jest poza limitem). */
export const MAIL_ATTACHMENT_LIMITS = { files: 20, totalBytes: 20 * 1024 * 1024 } as const;

export type MailAttachmentFolder = { id: string; name: string; detail?: string | null };
export type MailAttachmentFile = { id: string; name: string; size: number | null; mime: string; detail?: string | null };

/** Zawartość folderu w oknie „Dodaj z Dysku”: ścieżka (od „Dysk”), podfoldery i pliki; `note` — np. pokazano tylko część plików. */
export type MailAttachmentListing = {
  node: string;
  title: string;
  path: Array<{ id: string; name: string }>;
  folders: MailAttachmentFolder[];
  files: MailAttachmentFile[];
  note?: string | null;
};

/** Podpisany adres pobrania pliku Dysku (ważny chwilę) — przeglądarka i Mac pobierają treść przed dołączeniem. */
export type MailAttachmentLink = { url: string; name: string; mime: string; size: number | null };

/** Załącznik w formacie funkcji poczty (`send-email`, `send-offer-email`, `send-invoice-email`). */
export type MailRelayAttachment = { filename: string; content: string; contentType: string; contentDisposition: 'attachment' };

export const formatMailAttachmentSize = (bytes: number | null | undefined): string => {
  const value = Number(bytes || 0);
  if (!Number.isFinite(value) || value <= 0) return '';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(value / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
};

/** Nazwa pliku w wiadomości: bez ścieżki i znaków sterujących, do 200 znaków (z zachowaniem rozszerzenia). */
export function mailAttachmentName(value: unknown, fallback = 'zalacznik'): string {
  const raw = String(value ?? '').split(/[\\/]/).pop() || '';
  const printable = Array.from(raw).map((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127 ? ' ' : character;
  }).join('');
  const clean = printable.replace(/\s+/g, ' ').trim();
  const name = clean || fallback;
  if (name.length <= 200) return name;
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 && name.length - dot <= 12 ? name.slice(dot) : '';
  return `${name.slice(0, 200 - extension.length)}${extension}`;
}

/** Komunikat, gdy dodatkowe załączniki przekraczają limit (`null` — w porządku). */
export function mailAttachmentsProblem(count: number, totalBytes: number): string | null {
  if (count > MAIL_ATTACHMENT_LIMITS.files) return `Możesz dołączyć najwyżej ${MAIL_ATTACHMENT_LIMITS.files} plików.`;
  if (totalBytes > MAIL_ATTACHMENT_LIMITS.totalBytes) {
    return `Załączniki mają łącznie ${formatMailAttachmentSize(totalBytes)} — limit to ${formatMailAttachmentSize(MAIL_ATTACHMENT_LIMITS.totalBytes)}. Usuń część plików albo udostępnij je linkiem z Materiałów.`;
  }
  return null;
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** Błąd danych od okna (status 400 — trasy natywne pokazują komunikat zamiast błędu serwera). */
const invalid = (message: string) => Object.assign(new Error(message), { status: 400 });

/**
 * Dodatkowe załączniki wysyłane przez serwer CRM (okna wysyłki na Macu: `attachments: [{filename, content (base64),
 * contentType}]` — pliki z komputera i pobrane z Dysku): liczba i łączny rozmiar, nazwy bez ścieżki, typ MIME, zawsze jako
 * załącznik (nie obraz w treści). Błąd — komunikat dla okna.
 */
export function mailRelayAttachments(value: unknown): MailRelayAttachment[] {
  if (value == null) return [];
  if (!Array.isArray(value)) throw invalid('Nieprawidłowe załączniki.');
  if (value.length > MAIL_ATTACHMENT_LIMITS.files) throw invalid(mailAttachmentsProblem(value.length, 0) || 'Za dużo załączników.');
  let total = 0;
  const result: MailRelayAttachment[] = [];
  for (const item of value as Array<Record<string, unknown>>) {
    if (!item || typeof item !== 'object') throw invalid('Nieprawidłowe załączniki.');
    const content = String(item.content ?? '').replace(/\s+/g, '');
    if (!content || content.length % 4 !== 0 || !BASE64.test(content)) {
      throw invalid(`Nie udało się odczytać pliku „${mailAttachmentName(item.filename)}”.`);
    }
    total += Math.floor((content.length * 3) / 4) - (content.endsWith('==') ? 2 : content.endsWith('=') ? 1 : 0);
    const problem = mailAttachmentsProblem(result.length + 1, total);
    if (problem) throw invalid(problem);
    const type = String(item.contentType ?? '').trim().toLowerCase();
    result.push({
      filename: mailAttachmentName(item.filename),
      content,
      contentType: /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(type) ? type : 'application/octet-stream',
      contentDisposition: 'attachment',
    });
  }
  return result;
}
