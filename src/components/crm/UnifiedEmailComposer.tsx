'use client';

import dynamic from 'next/dynamic';
import { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, Code, Eye, Paperclip, Send } from 'lucide-react';
import 'react-quill/dist/quill.snow.css';
import {
  buildCompanyEmailBody,
  buildCompanySignatureHtml,
} from '@/lib/buildCompanySignature';
import type { EmailTemplatePurpose } from '@/lib/buildCompanySignature';
import { supabase } from '@/lib/supabase/browser';
import RecipientInput from '@/components/crm/RecipientInput';
import { compareSendingAccounts } from '@/lib/CRM/messages/sendingAccount';
import EmailAttachmentsField from '@/components/crm/email/EmailAttachmentsField';
import { addMailFiles, draggingMailFiles, droppedMailFiles } from '@/components/crm/email/mailAttachmentFiles';
import EmailQuoteFrame from './email/EmailQuoteFrame';

const ReactQuill = dynamic(() => import('react-quill'), { ssr: false });

/** Czerwona obwódka pustego wymaganego pola (bez konfliktu z kolorem ramki pola). */
const invalidRing = (error?: string) => (error ? ' ring-2 ring-red-400/70' : '');

export interface UnifiedEmailDraft {
  fromAccountId: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  messageHtml: string;
  deliveryMode?: 'now' | 'scheduled';
  scheduledAt?: string;
}

export interface UnifiedEmailAccount {
  id: string;
  email_address: string;
  from_name?: string | null;
  display_name?: string | null;
  account_name?: string | null;
  account_type?: string | null;
  is_default?: boolean | null;
  employee_id?: string | null;
}

export const loadUnifiedEmailAccounts = async (): Promise<UnifiedEmailAccount[]> => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];

  const { data: employee, error: employeeError } = await supabase
    .from('employees')
    .select('id')
    .or(`id.eq.${user.id},auth_user_id.eq.${user.id}`)
    .eq('is_active', true)
    .limit(1)
    .maybeSingle();
  if (employeeError) throw employeeError;
  const employeeId = employee?.id || user.id;

  const [personalResult, assignmentsResult] = await Promise.all([
    supabase
      .from('employee_email_accounts')
      .select('id,email_address,from_name,account_name,account_type,is_default,employee_id')
      .eq('employee_id', employeeId)
      .eq('is_active', true)
      .or('account_type.is.null,account_type.neq.system'),
    supabase
      .from('employee_email_account_assignments')
      .select('email_account_id')
      .eq('employee_id', employeeId)
      .eq('can_send', true),
  ]);
  if (personalResult.error) throw personalResult.error;
  if (assignmentsResult.error) throw assignmentsResult.error;

  const assignedIds = (assignmentsResult.data || []).map((row) => row.email_account_id);
  let assignedAccounts: UnifiedEmailAccount[] = [];
  if (assignedIds.length) {
    const assignedResult = await supabase
      .from('employee_email_accounts')
      .select('id,email_address,from_name,account_name,account_type,is_default,employee_id')
      .in('id', assignedIds)
      .eq('is_active', true)
      .or('account_type.is.null,account_type.neq.system');
    if (assignedResult.error) throw assignedResult.error;
    assignedAccounts = assignedResult.data || [];
  }

  return Array.from(
    new Map(
      [...(personalResult.data || []), ...assignedAccounts].map((account) => [account.id, account]),
    ).values(),
  // Pierwsza skrzynka jest domyślna w oknach wysyłki: własna skrzynka osoby wysyłającej (nie wspólna ani systemowa).
  ).sort(compareSendingAccounts(employeeId));
};

export interface UnifiedReplyContext {
  from: string;
  to?: string | string[] | null;
  cc?: string | string[] | null;
}

interface UnifiedEmailComposerProps {
  draft: UnifiedEmailDraft;
  onChange: (draft: UnifiedEmailDraft) => void;
  accounts: UnifiedEmailAccount[];
  accountsLoading?: boolean;
  disabled?: boolean;
  showPreview: boolean;
  onShowPreviewChange: (show: boolean) => void;
  previewHtml: string;
  previewLoading?: boolean;
  recipientEditor?: ReactNode;
  allowScheduling?: boolean;
  recipientHint?: ReactNode;
  recipientSuggestions?: ReactNode;
  editorAction?: ReactNode;
  afterEditor?: ReactNode;
  /** Stopka wybranej skrzynki pokazana pod treścią (tak jak zobaczy ją odbiorca); pusta — bez podglądu stopki. */
  signaturePreviewHtml?: string;
  /**
   * Cytat odpowiedzi albo przekazywana wiadomość — w tym samym oknie treści, pod stopką, jak w Thunderbirdzie (do skrócenia
   * i poprawek; `onQuoteChange` — wersja po edycji). Brak — okno bez cytatu.
   */
  quoteHtml?: string;
  onQuoteChange?: (html: string) => void;
  /** Puste wymagane pola po próbie wysyłki — czerwona ramka i podpowiedź przy polu (zamiast komunikatu w okienku). */
  fieldErrors?: Partial<Record<'fromAccountId' | 'to' | 'subject' | 'messageHtml', string>>;
  children?: ReactNode;
  accountHelp?: ReactNode;
  replyContext?: UnifiedReplyContext;
  /**
   * Dodatkowe załączniki (pliki z komputera i z Dysku, `EmailAttachmentsField`): podane — okno ma pole „Załączniki”, a pliki
   * przeciągnięte na całe okno wiadomości (także na treść) trafiają do załączników.
   */
  attachments?: File[];
  onAttachmentsChange?: (files: File[]) => void;
  /** Event okna wysyłki — „Z plików eventu” i skrót w Dysku. */
  attachmentsEventId?: string | null;
  /** Objaśnienie pod nagłówkiem załączników (np. dokument dołączany zawsze). */
  attachmentsHint?: ReactNode;
}

const emailEditorModules = {
  toolbar: [
    ['bold', 'italic', 'underline', 'strike'],
    [{ list: 'ordered' }, { list: 'bullet' }],
    [{ indent: '-1' }, { indent: '+1' }],
    [{ align: [] }],
    ['link'],
    ['clean'],
  ],
};

const emailEditorFormats = [
  'bold',
  'italic',
  'underline',
  'strike',
  'list',
  'bullet',
  'indent',
  'align',
  'link',
];

export const plainTextToEmailHtml = (value: string): string => {
  const escaped = value
    .replace(/\r\n?/g, '\n')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
    .replace(/\t/g, '    ')
    .replace(/ {2,}/g, (spaces) => '&nbsp;'.repeat(spaces.length - 1) + ' ');
  return escaped.split('\n').map((line) => `<p>${line || '<br>'}</p>`).join('');
};

export const normalizeUnifiedEmailHtml = (html: string, compactSpacing = false): string => {
  if (!html || typeof window === 'undefined') return html;

  const documentNode = new DOMParser().parseFromString(html, 'text/html');
  documentNode
    .querySelectorAll('script, style, iframe, object, embed, form, input, button, meta, link, base')
    .forEach((element) => element.remove());

  documentNode.body.querySelectorAll<HTMLElement>('*').forEach((element) => {
    Array.from(element.attributes).forEach((attribute) => {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim().toLowerCase();
      if (
        name.startsWith('on') ||
        ((name === 'href' || name === 'src') && value.startsWith('javascript:'))
      ) {
        element.removeAttribute(attribute.name);
      }
    });

    // Wcięcie jak w edytorze (Quill: 3em na poziom).
    const indentMatch = element.className.match(/(?:^|\s)ql-indent-(\d+)(?:\s|$)/);
    if (indentMatch) element.style.marginLeft = `${Number(indentMatch[1]) * 3}em`;

    if (element.classList.contains('ql-align-center')) element.style.textAlign = 'center';
    if (element.classList.contains('ql-align-right')) element.style.textAlign = 'right';
    if (element.classList.contains('ql-align-justify')) element.style.textAlign = 'justify';
  });

  // Odbiorca widzi to samo co okno treści: wiersze bez dodatkowych odstępów (pusty wiersz = pusta linia), jak w edytorze.
  documentNode.body.querySelectorAll<HTMLElement>('p').forEach((paragraph) => {
    paragraph.style.marginTop = '0';
    paragraph.style.marginBottom = '0';
    if (compactSpacing) {
      paragraph.style.padding = '0';
      paragraph.style.height = 'auto';
      paragraph.style.minHeight = '0';
      paragraph.style.lineHeight = '20px';
      paragraph.style.whiteSpace = 'normal';
      if (!paragraph.className.includes('ql-indent-')) paragraph.style.marginLeft = '0';
    }
    paragraph.style.marginRight = '0';
  });
  documentNode.body.querySelectorAll<HTMLElement>('ol, ul').forEach((list) => {
    list.style.margin = '0';
    list.style.paddingLeft = '26px';
  });
  documentNode.body.querySelectorAll<HTMLElement>('li').forEach((item) => {
    item.style.marginTop = '0';
    item.style.marginBottom = '0';
    item.style.marginRight = '0';
  });

  if (compactSpacing) {
    documentNode.body.querySelectorAll<HTMLElement>('div').forEach(element => {
      element.style.margin = '0';
      element.style.padding = '0';
      element.style.height = 'auto';
      element.style.minHeight = '0';
      element.style.whiteSpace = 'normal';
    });
    const isEmptyParagraph = (element: Element | null) => element?.tagName === 'P'
      && !element.textContent?.trim() && !element.querySelector('img');
    while (isEmptyParagraph(documentNode.body.firstElementChild)) documentNode.body.firstElementChild!.remove();
    while (isEmptyParagraph(documentNode.body.lastElementChild)) documentNode.body.lastElementChild!.remove();
    documentNode.body.querySelectorAll('p').forEach(paragraph => {
      if (isEmptyParagraph(paragraph) && isEmptyParagraph(paragraph.previousElementSibling)) paragraph.remove();
    });
  }

  // Email clients collapse ordinary runs of spaces even when the editor displays them.
  const textNodes = documentNode.createTreeWalker(documentNode.body, NodeFilter.SHOW_TEXT);
  let textNode: Node | null;
  while ((textNode = textNodes.nextNode())) {
    textNode.nodeValue = (textNode.nodeValue || '')
      .replace(/\t/g, '    ')
      .replace(/ {2,}/g, (spaces) => '\u00a0'.repeat(spaces.length - 1) + ' ');
  }
  return documentNode.body.innerHTML;
};

export const hasUnifiedEmailBody = (html: string): boolean => {
  if (!html) return false;
  if (typeof window !== 'undefined') {
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    return Boolean(parsed.body.textContent?.replace(/\u00a0/g, ' ').trim());
  }
  return Boolean(html.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').trim());
};

export const unifiedEmailHtmlToPlainText = (html: string): string => {
  // textContent alone joins adjacent paragraphs and discards every <br>.
  const separated = html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<p\b[^>]*>\s*(?:<br\s*\/?>|&nbsp;|\u00a0)?\s*<\/p>/gi, '\n')
    .replace(/<(?:p|div|li)\b[^>]*>/gi, (tag) => {
      const indent = tag.match(/\bql-indent-(\d+)\b/);
      return indent ? ' '.repeat(Math.min(8, Number(indent[1])) * 4) : '';
    })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6]|blockquote|tr)>/gi, '\n')
    .replace(/<\/(?:td|th)>/gi, '\t')
    .replace(/<[^>]*>/g, '');
  const decoded = typeof window !== 'undefined'
    ? new DOMParser().parseFromString(separated, 'text/html').body.textContent || ''
    : separated.replace(/&(#x[0-9a-f]+|#\d+|nbsp|amp|lt|gt|quot|apos);/gi, (entity, code: string) => {
        const named: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
        if (!code.startsWith('#')) return named[code.toLowerCase()] ?? entity;
        const number = code.toLowerCase().startsWith('#x') ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return number >= 0 && number <= 0x10ffff ? String.fromCodePoint(number) : entity;
      });
  return decoded.replace(/\u00a0/g, ' ').replace(/^\n+|\n+$/g, '');
};

interface BuildUnifiedEmailOptions {
  draft: UnifiedEmailDraft;
  purpose: EmailTemplatePurpose;
  recipientName?: string;
  companyId?: string | null;
  quotedHtml?: string;
}

export const buildUnifiedEmailContent = async (
  options: BuildUnifiedEmailOptions,
): Promise<{ html: string; signatureHtml: string }> => {
  const signature = await buildCompanySignatureHtml({
    companyId: options.companyId,
    emailAccountId: options.draft.fromAccountId || null,
  });
  const result = await buildCompanyEmailBody({
    content: normalizeUnifiedEmailHtml(options.draft.messageHtml, options.purpose === 'offer' || options.purpose === 'invoice'),
    contentIsHtml: true,
    subject: options.draft.subject,
    recipientName: options.recipientName,
    signatureHtml: signature.html,
    purpose: options.purpose,
    companyId: options.companyId,
    emailAccountId: options.draft.fromAccountId || null,
  });
  return {
    html: `${result.html}${options.quotedHtml || ''}`,
    signatureHtml: result.signatureHtml || signature.html,
  };
};

export const buildUnifiedEmailHtml = async (
  options: BuildUnifiedEmailOptions,
): Promise<string> => (await buildUnifiedEmailContent(options)).html;

const extractAddresses = (value: string | string[] | null | undefined): string[] => {
  const source = Array.isArray(value) ? value.join(',') : value || '';
  const matches = source.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
  return Array.from(new Set(matches.map((address) => address.trim().toLowerCase())));
};

const getAccountLabel = (account: UnifiedEmailAccount): string => {
  const name = account.display_name || account.account_name || account.from_name || '';
  const shared = account.account_type === 'shared' ? ' (wspólna)' : '';
  return `${name ? `${name} — ` : ''}${account.email_address}${shared}`;
};

const toLocalDateTimeInput = (date: Date): string => {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
};

const getDefaultScheduledAt = (): string => {
  const candidate = new Date();
  candidate.setDate(candidate.getDate() + 1);
  candidate.setHours(7, 30, 0, 0);
  return toLocalDateTimeInput(candidate);
};

export default function UnifiedEmailComposer({
  draft,
  onChange,
  accounts,
  accountsLoading = false,
  disabled = false,
  showPreview,
  onShowPreviewChange,
  previewHtml,
  previewLoading = false,
  recipientEditor,
  allowScheduling = true,
  recipientHint,
  recipientSuggestions,
  editorAction,
  afterEditor,
  signaturePreviewHtml,
  quoteHtml,
  onQuoteChange,
  fieldErrors,
  children,
  accountHelp,
  replyContext,
  attachments,
  onAttachmentsChange,
  attachmentsEventId,
  attachmentsHint,
}: UnifiedEmailComposerProps) {
  const [replyMode, setReplyMode] = useState<'reply' | 'replyAll'>('reply');
  const [attachmentNote, setAttachmentNote] = useState<string | null>(null);
  const [fileDrag, setFileDrag] = useState(false);
  const dragDepth = useRef(0);
  const acceptsFiles = Boolean(attachments && onAttachmentsChange) && !disabled;
  const selectedAccountEmail = accounts.find((account) => account.id === draft.fromAccountId)
    ?.email_address;

  const replyAllCc = useMemo(() => {
    if (!replyContext) return '';
    const primaryRecipients = new Set(extractAddresses(draft.to));
    const excluded = new Set([
      ...primaryRecipients,
      ...extractAddresses(selectedAccountEmail),
      ...extractAddresses(replyContext.from),
    ]);
    return [...extractAddresses(replyContext.to), ...extractAddresses(replyContext.cc)]
      .filter((address, index, all) => !excluded.has(address) && all.indexOf(address) === index)
      .join(', ');
  }, [draft.to, replyContext, selectedAccountEmail]);

  useEffect(() => {
    if (replyMode === 'replyAll') {
      onChange({ ...draft, cc: replyAllCc });
    }
  }, [replyAllCc, replyMode]);

  const change = (patch: Partial<UnifiedEmailDraft>) => onChange({ ...draft, ...patch });

  /** Pliki upuszczone na okno wiadomości (poza polem „Załączniki”, które obsługuje je samo). */
  const dropHandlers = acceptsFiles ? {
    onDragEnter: (event: React.DragEvent<HTMLDivElement>) => {
      if (!draggingMailFiles(event.dataTransfer)) return;
      dragDepth.current += 1;
      setFileDrag(true);
    },
    onDragOver: (event: React.DragEvent<HTMLDivElement>) => {
      if (!draggingMailFiles(event.dataTransfer)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    },
    onDragLeave: (event: React.DragEvent<HTMLDivElement>) => {
      if (!draggingMailFiles(event.dataTransfer)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (!dragDepth.current) setFileDrag(false);
    },
    onDropCapture: () => {
      dragDepth.current = 0;
      setFileDrag(false);
    },
    onDrop: (event: React.DragEvent<HTMLDivElement>) => {
      if (!draggingMailFiles(event.dataTransfer)) return;
      event.preventDefault();
      const dropped = droppedMailFiles(event.dataTransfer);
      const result = addMailFiles(attachments || [], dropped.files, dropped.skippedFolders);
      onAttachmentsChange?.(result.files);
      setAttachmentNote(result.note);
    },
  } : {};

  return (
    <div className="relative space-y-4" {...dropHandlers}>
      {fileDrag && (
        <div className="pointer-events-none absolute -inset-2 z-20 flex items-center justify-center rounded-xl border-2 border-dashed border-[#d3bb73] bg-[#1c1f33]/80">
          <span className="flex items-center gap-2 rounded-full bg-[#0f1119] px-4 py-2 text-sm text-[#d3bb73]">
            <Paperclip className="h-4 w-4" />Upuść, aby dołączyć pliki do wiadomości
          </span>
        </div>
      )}
      <div className="flex items-center justify-between gap-3">
        {replyContext && replyAllCc ? (
          <div className="inline-flex rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] p-1">
            <button
              type="button"
              onClick={() => {
                setReplyMode('reply');
                change({ cc: '' });
              }}
              className={`rounded-md px-3 py-1.5 text-xs transition-colors ${
                replyMode === 'reply' ? 'bg-[#d3bb73] text-[#1c1f33]' : 'text-[#e5e4e2]/70'
              }`}
            >
              Odpowiedz
            </button>
            <button
              type="button"
              onClick={() => {
                setReplyMode('replyAll');
                change({ cc: replyAllCc });
              }}
              className={`rounded-md px-3 py-1.5 text-xs transition-colors ${
                replyMode === 'replyAll'
                  ? 'bg-[#d3bb73] text-[#1c1f33]'
                  : 'text-[#e5e4e2]/70'
              }`}
            >
              Odpowiedz wszystkim
            </button>
          </div>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={() => onShowPreviewChange(!showPreview)}
          disabled={previewLoading}
          className="ml-auto flex items-center gap-2 rounded-lg bg-[#0f1119] px-3 py-2 text-[#d3bb73] transition-colors hover:bg-[#1a1d2e] disabled:opacity-50"
        >
          {showPreview ? <Code className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          {previewLoading ? 'Przygotowuję…' : showPreview ? 'Edycja' : 'Podgląd'}
        </button>
      </div>

      {showPreview ? (
        <div>
          <div className="mb-4 rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] p-4 text-sm text-[#e5e4e2]/70">
            <strong>Podgląd:</strong> tak będzie wyglądać wiadomość u odbiorcy.
          </div>
          <div className="overflow-x-auto rounded-lg bg-white p-4 text-[#1c1f33] [color-scheme:light]">
            <div dangerouslySetInnerHTML={{ __html: previewHtml }} />
          </div>
        </div>
      ) : (
        <>
          <div>
            <label className="mb-2 block text-sm text-[#e5e4e2]/70">
              Konto nadawcze i stopka <span className="text-red-400">*</span>
            </label>
            <select
              value={draft.fromAccountId}
              onChange={(event) => change({ fromAccountId: event.target.value })}
              disabled={disabled || accountsLoading}
              aria-invalid={Boolean(fieldErrors?.fromAccountId)}
              className={`w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-4 py-3 text-white focus:border-[#d3bb73] focus:outline-none disabled:opacity-50${invalidRing(fieldErrors?.fromAccountId)}`}
            >
              <option value="">
                {accountsLoading ? 'Pobieranie dostępnych skrzynek…' : 'Wybierz skrzynkę'}
              </option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {getAccountLabel(account)}
                </option>
              ))}
            </select>
            {fieldErrors?.fromAccountId && <p role="alert" className="mt-1 text-xs text-red-300">{fieldErrors.fromAccountId}</p>}
            {accountHelp || (
              <p className="mt-1 text-xs text-[#e5e4e2]/45">
                Wybrana skrzynka określa nadawcę, adres odpowiedzi i właściwą stopkę firmową.
              </p>
            )}
            {!accountsLoading && accounts.length === 0 && (
              <p className="mt-2 text-xs text-red-300">
                Brak aktywnej skrzynki dostępnej do wysyłki.
              </p>
            )}
          </div>

          {recipientEditor ?? <>
          <div>
            <label className="mb-2 block text-sm text-[#e5e4e2]/70">
              Do <span className="text-red-400">*</span>
            </label>
            <RecipientInput
              value={draft.to}
              onChange={(to) => change({ to })}
              disabled={disabled}
              ariaLabel="Do"
              placeholder="Imię, nazwisko, firma albo adres — kilka adresów po przecinku"
              className={`w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-4 py-3 text-white focus:border-[#d3bb73] focus:outline-none disabled:opacity-50${invalidRing(fieldErrors?.to)}`}
            />
            {fieldErrors?.to && <p role="alert" className="mt-1 text-xs text-red-300">{fieldErrors.to}</p>}
            {recipientHint}
            {recipientSuggestions}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-2 block text-sm text-[#e5e4e2]/70">DW</label>
              <RecipientInput
                value={draft.cc}
                onChange={(cc) => change({ cc })}
                disabled={disabled}
                ariaLabel="DW"
                placeholder="adresy po przecinku"
                className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-4 py-3 text-white focus:border-[#d3bb73] focus:outline-none disabled:opacity-50"
              />
            </div>
            <div>
              <label className="mb-2 block text-sm text-[#e5e4e2]/70">UDW</label>
              <RecipientInput
                value={draft.bcc}
                onChange={(bcc) => change({ bcc })}
                disabled={disabled}
                ariaLabel="UDW"
                placeholder="adresy ukryte po przecinku"
                className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-4 py-3 text-white focus:border-[#d3bb73] focus:outline-none disabled:opacity-50"
              />
            </div>
          </div>

          </>}

          <div>
            <label className="mb-2 block text-sm text-[#e5e4e2]/70">
              Temat <span className="text-red-400">*</span>
            </label>
            <input
              type="text"
              value={draft.subject}
              onChange={(event) => change({ subject: event.target.value })}
              disabled={disabled}
              placeholder="Temat wiadomości"
              aria-invalid={Boolean(fieldErrors?.subject)}
              className={`w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-4 py-3 text-white focus:border-[#d3bb73] focus:outline-none disabled:opacity-50${invalidRing(fieldErrors?.subject)}`}
            />
            {fieldErrors?.subject && <p role="alert" className="mt-1 text-xs text-red-300">{fieldErrors.subject}</p>}
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-3">
              <label className="block text-sm text-[#e5e4e2]/70">Wiadomość</label>
              {editorAction}
            </div>
            {/* Odpowiedź / przekazanie: treść, stopka i cytat w jednym oknie przewijanym jako całość (jak w Thunderbirdzie). */}
            <div className={`unified-email-editor ${quoteHtml !== undefined ? 'unified-email-editor--document max-h-[65vh] overflow-y-auto' : 'overflow-hidden'} rounded-lg border border-[#d3bb73]/25 bg-[#2c0b18] focus-within:border-[#e2cd8d]${invalidRing(fieldErrors?.messageHtml)}`}>
              <ReactQuill
                theme="snow"
                value={draft.messageHtml}
                onChange={(messageHtml) => change({ messageHtml })}
                readOnly={disabled}
                modules={emailEditorModules}
                formats={emailEditorFormats}
                placeholder="Wpisz treść wiadomości..."
              />
              {quoteHtml !== undefined && (
                <div className="bg-white text-[#1c1f33] [color-scheme:light]">
                  {signaturePreviewHtml?.trim() ? (
                    <div className="pointer-events-none select-none px-4 pt-3" dangerouslySetInnerHTML={{ __html: signaturePreviewHtml }} />
                  ) : null}
                  <EmailQuoteFrame html={quoteHtml} onChange={onQuoteChange} label="Cytowana wiadomość" />
                </div>
              )}
            </div>
            {fieldErrors?.messageHtml && <p role="alert" className="mt-1 text-xs text-red-300">{fieldErrors.messageHtml}</p>}
            {quoteHtml === undefined && signaturePreviewHtml?.trim() ? (
              <div className="mt-2 overflow-x-auto rounded-lg bg-white px-4 py-3 text-[#1c1f33] [color-scheme:light]">
                <p className="mb-2 text-[11px] uppercase text-[#1c1f33]/45">Stopka na końcu wiadomości</p>
                <div className="pointer-events-none select-none" dangerouslySetInnerHTML={{ __html: signaturePreviewHtml }} />
              </div>
            ) : null}
            <p className="mt-2 text-xs text-[#e5e4e2]/50">
              Dostępne są listy, podpunkty, wcięcia, wyrównanie, linki i podstawowe formatowanie. Odstępy między wierszami są
              takie jak w polu treści. Stopka jest dodawana automatycznie.
            </p>
            {afterEditor}
          </div>

          {attachments && onAttachmentsChange && (
            <EmailAttachmentsField
              files={attachments}
              onChange={onAttachmentsChange}
              eventId={attachmentsEventId}
              disabled={disabled}
              note={attachmentNote}
              onNote={setAttachmentNote}
              hint={attachmentsHint}
            />
          )}

          {allowScheduling&&<div className="rounded-xl border border-[#d3bb73]/20 bg-[#0f1119]/80 p-4">
            <div className="mb-3 flex items-start gap-3">
              <CalendarClock className="mt-0.5 h-5 w-5 shrink-0 text-[#d3bb73]" />
              <div>
                <p className="text-sm font-medium text-[#e5e4e2]">Termin wysyłki</p>
                <p className="mt-1 text-xs text-[#e5e4e2]/50">
                  Wiadomość zaplanowana na później zostanie wysłana także po zamknięciu CRM.
                </p>
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                disabled={disabled}
                onClick={() => change({ deliveryMode: 'now' })}
                className={`flex items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm transition-colors disabled:opacity-50 ${
                  (draft.deliveryMode || 'now') === 'now'
                    ? 'border-[#d3bb73] bg-[#d3bb73]/15 text-[#f0dda0]'
                    : 'border-[#d3bb73]/15 text-[#e5e4e2]/60 hover:border-[#d3bb73]/35'
                }`}
              >
                <Send className="h-4 w-4" />
                Wyślij teraz
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() =>
                  change({
                    deliveryMode: 'scheduled',
                    scheduledAt: draft.scheduledAt || getDefaultScheduledAt(),
                  })
                }
                className={`flex items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm transition-colors disabled:opacity-50 ${
                  draft.deliveryMode === 'scheduled'
                    ? 'border-[#d3bb73] bg-[#d3bb73]/15 text-[#f0dda0]'
                    : 'border-[#d3bb73]/15 text-[#e5e4e2]/60 hover:border-[#d3bb73]/35'
                }`}
              >
                <CalendarClock className="h-4 w-4" />
                Wyślij później
              </button>
            </div>
            {draft.deliveryMode === 'scheduled' && (
              <div className="mt-3">
                <label className="mb-2 block text-xs font-medium uppercase tracking-wide text-[#e5e4e2]/55">
                  Dokładna data i godzina
                </label>
                <input
                  type="datetime-local"
                  step={60}
                  value={draft.scheduledAt || ''}
                  min={toLocalDateTimeInput(new Date(Date.now() + 60_000))}
                  onChange={(event) => change({ scheduledAt: event.target.value })}
                  disabled={disabled}
                  className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#2c0b18] px-4 py-3 text-[#e5e4e2] [color-scheme:dark] focus:border-[#d3bb73] focus:outline-none disabled:opacity-50"
                />
                <p className="mt-2 text-xs text-[#e5e4e2]/45">
                  Strefa czasowa: Europe/Warsaw. Możesz wpisać dowolną minutę, np. 07:43.
                </p>
              </div>
            )}
          </div>}

          {children}
        </>
      )}

      <style jsx global>{`
        /* Kolory z motywu CRM (burgund, granat, ciemny, jasny — styles/crm-themes.css). */
        .unified-email-editor .ql-toolbar.ql-snow {
          border: 0;
          border-bottom: 1px solid rgba(211, 187, 115, 0.28);
          background: var(--brand-burgundy-850, #351020);
        }
        .unified-email-editor .ql-container.ql-snow {
          border: 0;
          background: var(--brand-burgundy-900, #2c0b18);
          font-family: Arial, sans-serif;
          font-size: 14px;
        }
        .unified-email-editor--document .ql-toolbar.ql-snow {
          position: sticky;
          top: 0;
          z-index: 1;
        }
        .unified-email-editor--document .ql-editor {
          max-height: none;
          min-height: 160px;
        }
        .unified-email-editor .ql-editor {
          min-height: 220px;
          max-height: 360px;
          overflow-y: auto;
          color: #e5e4e2;
          line-height: 1.6;
        }
        .unified-email-editor .ql-editor.ql-blank::before {
          color: rgba(229, 228, 226, 0.35);
          font-style: normal;
        }
        .unified-email-editor .ql-stroke { stroke: rgba(240, 221, 160, 0.82); }
        .unified-email-editor .ql-fill { fill: rgba(229, 228, 226, 0.75); }
        .unified-email-editor .ql-picker { color: rgba(229, 228, 226, 0.75); }
        .unified-email-editor .ql-toolbar button:hover .ql-stroke,
        .unified-email-editor .ql-toolbar button.ql-active .ql-stroke { stroke: #d3bb73; }
        .unified-email-editor .ql-toolbar button:hover .ql-fill,
        .unified-email-editor .ql-toolbar button.ql-active .ql-fill { fill: #d3bb73; }
      `}</style>
    </div>
  );
}
