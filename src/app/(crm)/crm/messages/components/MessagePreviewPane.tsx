'use client';
import { useState } from 'react';
import { canClaimMessageInquiry } from '@/lib/CRM/messages/salesContext';
import MessageSalesBadge from '@/components/crm/MessageSalesBadge';
import { useRouter } from 'next/navigation';

import { formatSystemSubject } from '@/lib/ui/systemLabels';
import InquiryTypeBadges from '@/components/crm/inquiries/InquiryTypeBadges';

import {
  ArrowLeft,
  ExternalLink,
  Forward,
  Inbox,
  ListPlus,
  ListTodo,
  Loader2,
  Reply,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import ResponsiveActionBar from '@/components/crm/ResponsiveActionBar';
import {
  useGetMessageDetailsQuery,
  type MessageDetails,
  type MessageListItem,
} from '@/store/api/messagesApi';
import EmailHtmlPreview from './EmailHtmlPreview';
import MessageAttachments from './MessageAttachments';
import { MailSafetyPanel, SpamNotice, useLinkConfirm } from './MailSafetyPanel';

interface MessagePreviewPaneProps {
  message: MessageListItem | null;
  canManage: boolean;
  canTrash?: boolean;
  canSend: boolean;
  onClose: () => void;
  onOpenInNewWindow: (message: MessageListItem) => void;
  onReply: (message: MessageDetails) => void;
  onForward: (message: MessageDetails) => void;
  onAssign: (message: MessageDetails) => void;
  onCreateInquiry: (message: MessageDetails) => void;
  /** „Dodaj do zapytań i przypisz mnie” jednym kliknięciem — opiekunem zostaje osoba, która kliknęła. */
  onQuickInquiry?: (message: MessageDetails) => Promise<void>;
  onCreateTask?: (message: MessageDetails) => void;
  onDelete: (message: MessageDetails) => void;
  /** Porządkowanie skrzynki (jak kosz): „Oznacz jako spam” / „To nie spam” przy odebranej wiadomości. */
  canSpam?: boolean;
  onSpam?: (message: MessageDetails) => void;
  onNotSpam?: (message: MessageDetails) => void;
  /** Id wiadomości, którą właśnie przywracamy ze Spamu. */
  restoringSpamId?: string | null;
}

const formatMessageDate = (date: string) =>
  new Date(date).toLocaleString('pl-PL', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

export function MessagePreviewPane({
  message,
  canManage,
  canTrash = false,
  canSend,
  onClose,
  onOpenInNewWindow,
  onReply,
  onForward,
  onAssign,
  onCreateInquiry,
  onQuickInquiry,
  onCreateTask,
  onDelete,
  canSpam = false,
  onSpam,
  onNotSpam,
  restoringSpamId = null,
}: MessagePreviewPaneProps) {
  const router = useRouter();
  const [addingInquiry, setAddingInquiry] = useState(false);
  // „Sprawdź wiadomość” — szczegóły oceny bezpieczeństwa rozwinięte dla tej wiadomości.
  const [safetyOpenFor, setSafetyOpenFor] = useState<string | null>(null);
  const confirmLink = useLinkConfirm();
  const previewable = Boolean(message && message.type !== 'draft');
  const { currentData: details, isFetching, error, refetch } = useGetMessageDetailsQuery(
    {
      id: message?.id || '',
      type:
        message?.type === 'contact_form' ||
        message?.type === 'sent' ||
        message?.type === 'received'
          ? message.type
          : 'received',
    },
    { skip: !previewable },
  );

  if (!message) {
    return (
      <div className="flex h-full min-h-0 flex-1 items-center justify-center bg-[#11141f] p-8">
        <div className="max-w-sm text-center">
          <Inbox className="mx-auto mb-3 h-10 w-10 text-[#d3bb73]/30" />
          <p className="text-sm font-medium text-[#e5e4e2]/70">Wybierz wiadomość</p>
          <p className="mt-1 text-xs leading-relaxed text-[#e5e4e2]/40">
            Jej treść i załączniki pojawią się tutaj bez otwierania kolejnej karty.
          </p>
        </div>
      </div>
    );
  }

  if (message.type === 'draft') {
    return (
      <div className="flex h-full min-h-0 flex-1 items-center justify-center bg-[#11141f] p-8">
        <div className="text-center">
          <p className="mb-4 text-sm text-[#e5e4e2]/70">Wersję roboczą otwórz w pełnym edytorze.</p>
          <button
            type="button"
            onClick={() => onOpenInNewWindow(message)}
            className="inline-flex items-center gap-2 rounded-md bg-[#d3bb73] px-3 py-2 text-sm font-medium text-[#11141f]"
          >
            <ExternalLink className="h-4 w-4" />
            Otwórz w nowym oknie
          </button>
        </div>
      </div>
    );
  }

  if (isFetching && !details) {
    return (
      <div className="flex h-full min-h-0 flex-1 items-center justify-center bg-[#11141f]">
        <Loader2 className="h-6 w-6 animate-spin text-[#d3bb73]" />
      </div>
    );
  }

  if (error || !details) {
    return (
      <div className="flex h-full min-h-0 flex-1 items-center justify-center bg-[#11141f] p-6 text-center">
        <p className="text-sm text-red-300">Nie udało się pobrać treści wiadomości.</p>
      </div>
    );
  }

  const isSpam = Boolean(details.spamAt);
  const canActOnInbound = !details.isDeleted && (details.type === 'received' || details.type === 'contact_form');
  // Sprzedaż (przypisanie, zapytanie, zadanie) — nie dla wiadomości w Spamie.
  const canSell = canActOnInbound && !isSpam;
  const safety = details.type === 'received' ? details.safetyReport : undefined;
  const safetyOpen = safetyOpenFor === details.id;
  const toggleSafety = () => setSafetyOpenFor(safetyOpen ? null : details.id);
  const guardLinks = isSpam || (safety && safety.level !== 'safe');

  return (
    <section className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-[#11141f]">
      <header className="shrink-0 border-b border-[#d3bb73]/15 bg-[#171a28] px-3 py-2.5 sm:px-4 sm:py-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={onClose}
              className="mb-1 inline-flex items-center gap-1 text-xs text-[#e5e4e2]/60 hover:text-white lg:hidden"
            >
              <ArrowLeft className="h-4 w-4" />
              Lista
            </button>
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <h2 className="min-w-0 truncate text-sm font-semibold leading-snug text-white sm:text-base">
                {formatSystemSubject(details.subject)}
              </h2>
              {details.type === 'contact_form' && <InquiryTypeBadges title={details.subject} details={details.originalData} />}
              <time className="shrink-0 text-[10px] text-[#e5e4e2]/40 sm:text-[11px]">
                {formatMessageDate(details.date)}
              </time>
            </div>
            <div className="mt-1 flex min-w-0 flex-wrap gap-x-4 gap-y-0.5 text-[10px] leading-4 text-[#e5e4e2]/55 sm:text-[11px]">
              <span className="min-w-0 truncate">
                <span className="text-[#e5e4e2]/35">Od: </span>
                <span className="text-[#e5e4e2]/80">{details.from}</span>
              </span>
              <span className="min-w-0 truncate">
                <span className="text-[#e5e4e2]/35">Do: </span>
                {details.to}
              </span>
            </div>
          </div>

          <div className="shrink-0">
            <ResponsiveActionBar
              compact
              disabledBackground
              actions={[
                {
                  label: 'Otwórz w nowym oknie',
                  onClick: () => onOpenInNewWindow(message),
                  icon: <ExternalLink className="h-4 w-4" />,
                  pin: true,
                },
                // Odpowiedź na własną wysłaną wiadomość — do jej adresatów, w tym samym wątku (jak w Thunderbirdzie).
                ...(canSend && (canActOnInbound || (details.type === 'sent' && !details.isDeleted))
                  ? [
                      {
                        label: 'Odpowiedz',
                        onClick: () => onReply(details),
                        icon: <Reply className="h-4 w-4" />,
                        variant: 'primary' as const,
                        pin: true,
                      },
                    ] : []),
                ...(canManage && canSell ? [
                      {
                        label: 'Przypisz',
                        onClick: () => { const linked = (message.sales || details.sales)?.inquiries; if (linked?.length === 1) router.push(`/crm/inquiries/${linked[0].id}`); else onAssign(details); },
                        icon: <UserPlus className="h-4 w-4" />,
                      },
                      {
                        label: 'Dodaj do zapytań',
                        onClick: () => onCreateInquiry(details),
                        icon: <ListTodo className="h-4 w-4" />,
                      },
                    ]
                  : []),
                ...(canSell && onCreateTask
                  ? [
                      {
                        label: 'Utwórz zadanie',
                        onClick: () => onCreateTask(details),
                        icon: <ListPlus className="h-4 w-4" />,
                      },
                    ]
                  : []),
                ...(canSend && (details.type === 'received' || details.type === 'sent')
                  ? [
                      {
                        label: 'Przekaż',
                        onClick: () => onForward(details),
                        icon: <Forward className="h-4 w-4" />,
                      },
                    ]
                  : []),
                ...(safety
                  ? [
                      {
                        label: safetyOpen ? 'Ukryj ocenę bezpieczeństwa' : 'Sprawdź wiadomość',
                        onClick: toggleSafety,
                        icon: <ShieldCheck className="h-4 w-4" />,
                      },
                    ]
                  : []),
                ...(canSpam && details.type === 'received' && !details.isDeleted && !isSpam && onSpam
                  ? [
                      {
                        label: 'Oznacz jako spam',
                        onClick: () => onSpam(details),
                        icon: <ShieldAlert className="h-4 w-4" />,
                      },
                    ]
                  : []),
                ...(canSpam && details.type === 'received' && !details.isDeleted && isSpam && onNotSpam
                  ? [
                      {
                        label: 'To nie spam',
                        onClick: () => onNotSpam(details),
                        icon: <ShieldCheck className="h-4 w-4" />,
                        disabled: restoringSpamId === details.id,
                      },
                    ]
                  : []),
                ...(canTrash
                  ? [
                      {
                        label: details.isDeleted ? 'Przywróć z kosza' : 'Przenieś do kosza',
                        onClick: () => onDelete(details),
                        icon: <Trash2 className="h-4 w-4" />,
                        variant: 'danger' as const,
                      },
                    ]
                  : []),
              ]}
            />
          </div>
        </div>
        {(isSpam || (safety && (safety.level !== 'safe' || safetyOpen))) && (
          <div className="mt-3 space-y-2">
            {isSpam && details.spamAt && (
              <SpamNotice spamAt={details.spamAt} reason={details.spamReason}
                busy={restoringSpamId === details.id}
                onNotSpam={canSpam && !details.isDeleted && onNotSpam ? () => onNotSpam(details) : undefined} />
            )}
            {safety && (
              <MailSafetyPanel report={safety} open={safetyOpen} onToggle={toggleSafety}
                onSpam={canSpam && !isSpam && !details.isDeleted && onSpam ? () => onSpam(details) : undefined} />
            )}
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2 empty:hidden">
          <MessageSalesBadge sales={message.sales || details.sales} onOpen={id => router.push(`/crm/inquiries/${id}`)} />
          {canSell && <button type="button" disabled={addingInquiry} className="rounded-lg bg-[#d3bb73]/15 px-3 py-2 text-sm text-[#d3bb73] disabled:cursor-wait disabled:opacity-60" onClick={() => {
            const sales = message.sales || details.sales;
            const linked = sales?.inquiries;
            if (linked?.length === 1 && !canClaimMessageInquiry(sales)) { router.push(`/crm/inquiries/${linked[0].id}`); return; }
            const target = { ...details, sales };
            // Nowe zapytanie albo zapytanie z puli — od razu z opiekunem: osobą, która kliknęła (bez dodatkowego okna).
            if (onQuickInquiry && (!linked?.length || canClaimMessageInquiry(sales))) {
              setAddingInquiry(true);
              void onQuickInquiry(target).finally(() => setAddingInquiry(false));
            } else onCreateInquiry(target);
          }}>{addingInquiry ? 'Zapisywanie…' : canClaimMessageInquiry(message.sales || details.sales) ? 'Przypisz mnie do zapytania' : (message.sales || details.sales)?.inquiries.length ? 'Otwórz zapytanie' : 'Dodaj do zapytań i przypisz mnie'}</button>}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5">
        <div className="mx-auto max-w-4xl">
          {details.bodyHtml?.trim() ? (
            <EmailHtmlPreview
              html={details.bodyHtml}
              employeeId={details.originalData?.employee_id}
              emailAccountId={details.email_account_id}
              title={`Wiadomość: ${formatSystemSubject(details.subject)}`}
              confirmLink={guardLinks ? confirmLink : undefined}
            />
          ) : details.body?.trim() ? (
            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-[#e5e4e2]">
              {details.body}
            </p>
          ) : (
            <p className="text-sm italic text-[#e5e4e2]/40">Brak treści wiadomości</p>
          )}

        </div>
      </div>

      <div className="shrink-0 px-4 pb-2 empty:hidden sm:px-6 sm:pr-20">
        <MessageAttachments message={details} onRetry={() => { void refetch(); }} />
      </div>
    </section>
  );
}
