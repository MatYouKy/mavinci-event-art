'use client';
import { canClaimMessageInquiry, readMessageSalesContext } from '@/lib/CRM/messages/salesContext';
import MessageSalesBadge from '@/components/crm/MessageSalesBadge';
import MessageOwnerAvatars from '@/components/crm/MessageOwnerAvatars';
import { messageMatchesFolder } from '@/lib/CRM/messages/messageFolder';

import { formatSystemSubject } from '@/lib/ui/systemLabels';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useDispatch } from 'react-redux';
import { supabase } from '@/lib/supabase/browser';
import {
  Mail,
  RefreshCw,
  Search,
  Plus,
  Inbox,
  Loader2,
  Calendar,
  X,
  SlidersHorizontal,
  MessagesSquare,
  ChevronDown,
  ShieldAlert,
} from 'lucide-react';
import ComposeEmailModal from '@/components/crm/ComposeEmailModal';
import MessageActionsMenu from '@/components/crm/MessageActionsMenu';
import AssignMessageModal from '@/components/crm/AssignMessageModal';
import CreateInquiryFromMessageModal from '@/components/crm/CreateInquiryFromMessageModal';
import { addMessageInquiryAsMe } from '@/lib/CRM/messages/quickInquiry';
import CreateTaskFromMessageModal from '@/components/crm/CreateTaskFromMessageModal';
import { useCurrentEmployee } from '@/hooks/useCurrentEmployee';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useDialog } from '@/contexts/DialogContext';
import {
  messagesApi,
  useGetMessagesListQuery,
  useLazyGetMessageDetailsQuery,
  useMarkMessageAsReadMutation,
  useDeleteMessageMutation,
  useRestoreMessageMutation,
  useGetMailboxTrashPermissionsQuery,
  useToggleStarMessageMutation,
  useLazySearchMessagesQuery,
  useGetEmailAccountsQuery,
  useGetUnreadCountsByAccountQuery,
  type MessageFolder,
  type MessageListItem,
  type MessageDetails,
  type MessageType,
} from '@/store/api/messagesApi';
import ResponsiveActionBar from '@/components/crm/ResponsiveActionBar';
import { MessageMobileFilteredModal } from './components/MessageMobileFilteredModal';
import { MobileSearchModal } from './components/MobileSearchModal';
import { MessagesSidebar } from './components/MessagesSidebar';
import { MessagePreviewPane } from './components/MessagePreviewPane';
import { useMessageSpam } from './components/SpamDialog';
import { SpamSendersModal } from './components/SpamSendersModal';
import { SPAM_RETENTION_DAYS } from '@/lib/CRM/messages/mailSafety';
import { revalidateMessages } from './actions';
import {
  readMessageListCache,
  writeMessageListCache,
} from '@/lib/CRM/messages/messageListCache';
import { dispatchCrmEmail, formatScheduledEmailDate } from '@/lib/emailScheduling';
import { mailThreadHeaders, sentReplyRecipients } from '@/lib/CRM/messages/mailThread';
import { messageAttachmentFiles } from '@/components/crm/email/mailAttachmentFiles';
import { groupMailThreads, mailThreadRepliesLabel, mailThreadUnreadLabel, type MailThread } from '@/lib/CRM/messages/mailThreads';
import FullScreenLoader from '@/components/UI/Loader/CustomModalLoader';

const translateSubject = formatSystemSubject;

/** Wiadomość na liście z kluczem `typ:id` (wątki — `groupMailThreads`). */
type ListedMessage = MessageListItem & { key: string };

const extractReplyAddress = (message: MessageDetails | null) => {
  if (!message) return '';
  // Odpowiedź na własną wysłaną wiadomość — do jej adresatów (jak Thunderbird), żeby dopisać coś w tym samym wątku.
  if (message.type === 'sent') return sentReplyRecipients(message, message.to || '');
  const original = message.originalData || {};
  const candidate =
    (message.type === 'contact_form' ? original.email : original.reply_to || original.from_address) ||
    message.from;
  const bracketAddress = String(candidate).match(/<([^>]+)>/);
  return (bracketAddress?.[1] || candidate || '').trim();
};

const replySubject = (subject: string) =>
  /^(re|odp)\s*:/i.test(subject || '') ? subject : `Re: ${subject || '(bez tematu)'}`;

/** „Fwd: …” bez dublowania przedrostka (także „PD:”). */
const forwardSubject = (subject: string) =>
  /^(fwd?|pd)\s*:/i.test(subject || '') ? subject : `Fwd: ${subject || '(bez tematu)'}`;

/** Wiadomość pod odpowiedzią albo przekazaniem (`ComposeEmailModal`: cytat albo „Przekazana wiadomość”). */
const quoteContext = (message: MessageDetails) => ({
  from: message.from,
  to: message.to,
  cc: message.originalData?.raw_headers?.cc || message.originalData?.cc || null,
  date: message.date,
  subject: message.subject,
  body: message.body,
  bodyHtml: message.bodyHtml,
  messageId: message.originalData?.message_id || null,
});

interface MessagesPageClientProps {
  userId: string;
  hasContactFormAccess: boolean;
  canManage: boolean;
  canView: boolean;
}

export default function MessagesPageClient({
  userId,
  hasContactFormAccess: initialHasContactFormAccess,
  canManage: initialCanManage,
  canView: initialCanView,
}: MessagesPageClientProps) {
  const router = useRouter();
  const dispatch = useDispatch();
  const markingRef = useRef(false);
  const [markingAccountId, setMarkingAccountId] = useState<string | null>(null);
  const [markedCount, setMarkedCount] = useState(0);
  const { employee: currentEmployee, canCreateInModule } = useCurrentEmployee();
  const { showSnackbar } = useSnackbar();
  const { showConfirm } = useDialog();
  const canManage = initialCanManage;
  const canView = initialCanView;

  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Load email accounts using RTK Query
  const {
    data: accountsData,
    isLoading: isLoadingAccounts,
    isError: isAccountsError,
  } = useGetEmailAccountsQuery();

  const emailAccounts = accountsData?.accounts || [];
  const sendingAccounts = emailAccounts.filter(account => account.can_send === true);
  const canSend = (canView || canManage) && sendingAccounts.length > 0;
  const hasContactFormAccess = accountsData?.hasContactFormAccess ?? initialHasContactFormAccess;

  const [selectedAccount, setSelectedAccount] = useState<string>('');
  const [showNewMessageModal, setShowNewMessageModal] = useState(false);
  const [filterType, setFilterType] = useState<MessageFolder>('all');
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [messageToAssign, setMessageToAssign] = useState<{
    id: string;
    type: 'contact_form' | 'received';
    assignedTo: string | null;
  } | null>(null);
  const [replyToMessage, setReplyToMessage] = useState<any>(null);

  const [forwardMessage, setForwardMessage] = useState<any>(null);
  // „Przekaż”: załączniki oryginału pobrane przed otwarciem okna (jak Thunderbird) i postęp pobierania.
  const [forwardAttachments, setForwardAttachments] = useState<File[]>([]);
  const [preparingForward, setPreparingForward] = useState(false);
  const [offset, setOffset] = useState(0);
  const [allMessages, setAllMessages] = useState<MessageListItem[]>([]);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [showAdvancedSearch, setShowAdvancedSearch] = useState(false);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [isSearchMode, setIsSearchMode] = useState(false);
  const [showMobileSearch, setShowMobileSearch] = useState(false);
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [cacheRestoreVersion, setCacheRestoreVersion] = useState(0);
  const pageSize = 50;
  const observerTarget = useRef<HTMLDivElement>(null);
  const serverDataAppliedKeyRef = useRef<string | null>(null);

  const mailboxCacheKey = `${userId}:${selectedAccount}:${filterType}`;
  const scopeRef = useRef(mailboxCacheKey);
  scopeRef.current = mailboxCacheKey;
  const searchGeneration = useRef(0);

  const {
    currentData: messagesData,
    isLoading,
    isFetching,
    refetch,
    isSuccess,
  } = useGetMessagesListQuery(
    {
      emailAccountId: selectedAccount,
      offset,
      limit: pageSize,
      filterType,
    },
    {
      skip: !selectedAccount || emailAccounts.length === 0 || isSearchMode,
      refetchOnMountOrArgChange: false,
    },
  );

  const [triggerSearch, { data: searchData, isLoading: isSearching }] =
    useLazySearchMessagesQuery();

  const [markAsRead] = useMarkMessageAsReadMutation();
  const [deleteMessage] = useDeleteMessageMutation();
  const [restoreMessage] = useRestoreMessageMutation();
  const { data: trashMailboxIds = [] } = useGetMailboxTrashPermissionsQuery();
  const trashBusy = useRef(false);
  const canTrashMessage = (message: MessageListItem) => message.type === 'contact_form' ? canManage
    : Boolean(message.email_account_id && trashMailboxIds.includes(message.email_account_id));
  const [toggleStar] = useToggleStarMessageMutation();
  const [getMessageDetails] = useLazyGetMessageDetailsQuery();
  const { data: unreadCounts, refetch: refetchUnreadCounts } =
    useGetUnreadCountsByAccountQuery(undefined, {
      pollingInterval: 60000,
      refetchOnMountOrArgChange: true,
    });

  const handleMarkAllRead = async (accountId: string) => {
    if (markingRef.current) return;
    markingRef.current = true;
    setMarkingAccountId(accountId);
    setMarkedCount(0);
    let marked = 0;
    let missing = 0;
    let cursor: string | null = null;
    let cutoff: string | undefined;
    try {
      do {
        const response = await fetch('/bridge/messages/mark-all-read', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accountId, cursor, cutoff }),
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !Array.isArray(result?.ids)) {
          throw new Error(result?.error || 'Nie udało się oznaczyć wiadomości. Spróbuj ponownie.');
        }
        const changed = new Set<string>(result.ids);
        marked += changed.size;
        missing += result.missingOnServer || 0;
        setMarkedCount(marked);
        setAllMessages(previous => previous.map(message =>
          message.type === 'received' && changed.has(message.id) ? { ...message, isRead: true } : message,
        ));
        if (result.cursor && result.cursor === cursor) throw new Error('Synchronizacja została przerwana. Spróbuj ponownie.');
        cursor = result.cursor;
        cutoff = result.cutoff;
      } while (cursor);
      showSnackbar(
        marked === 0 ? 'Wszystkie wiadomości w tej skrzynce są już odczytane.'
          : missing > 0
            ? `Oznaczono jako odczytane: ${marked}. Dla ${missing} wiadomości zapisano zmianę tylko w CRM — nie odnaleziono ich jednoznacznie na serwerze pocztowym.`
            : `Oznaczono wszystkie wiadomości jako odczytane (${marked}).`,
        missing > 0 ? 'warning' : 'success',
      );
    } catch (error) {
      showSnackbar(`${marked > 0 ? `Oznaczono już ${marked} wiadomości. ` : ''}${error instanceof Error ? error.message : 'Nie udało się zakończyć operacji.'}`, 'error');
    } finally {
      markingRef.current = false;
      setMarkingAccountId(null);
      dispatch(messagesApi.util.invalidateTags(['Message', 'MessagesList']));
      void refetchUnreadCounts();
    }
  };

  const handleAdvancedSearch = async () => {
    if (!searchQuery.trim()) {
      showSnackbar('Wprowadź frazę do wyszukania', 'warning');
      return;
    }

    const generation = ++searchGeneration.current;
    const scope = mailboxCacheKey;
    setIsSearchMode(true);
    setAllMessages([]);

    try {
      const result = await triggerSearch({
        emailAccountId: selectedAccount,
        query: searchQuery,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        filterType: filterType as any,
      }).unwrap();

      if (generation !== searchGeneration.current || scope !== scopeRef.current) return;
      setAllMessages(result.messages.filter(m => messageMatchesFolder(m, selectedAccount, filterType)));
      showSnackbar(`Znaleziono ${result.total} wiadomości`, 'success');
    } catch (error) {
      if (generation !== searchGeneration.current || scope !== scopeRef.current) return;
      console.error('Search error:', error);
      showSnackbar('Błąd podczas wyszukiwania', 'error');
    }
  };

  const handleClearSearch = () => {
    searchGeneration.current++;
    setIsSearchMode(false);
    setSearchQuery('');
    setDateFrom('');
    setDateTo('');
    setShowAdvancedSearch(false);
    setOffset(0);
    setAllMessages([]);
    setSelectedMessageId(null);
    setCacheRestoreVersion((version) => version + 1);
  };

  const refetchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refetchDebounced = useCallback(() => {
    if (document.visibilityState !== 'visible') return;
    if (refetchTimer.current) clearTimeout(refetchTimer.current);
    refetchTimer.current = setTimeout(() => {
      setOffset(0);
      refetch();
    }, 250);
  }, [refetch]);

  // Set selectedAccount when accounts are loaded
  useEffect(() => {
    if (emailAccounts.length > 0 && !selectedAccount) {
      setSelectedAccount(emailAccounts[0].id);
    }
  }, [emailAccounts, selectedAccount]);

  useEffect(() => {
    if (messagesData?.messages && !isSearchMode) {
      serverDataAppliedKeyRef.current = mailboxCacheKey;
      if (offset === 0) {
        const fresh = messagesData.messages.filter(m => messageMatchesFolder(m, selectedAccount, filterType));
        setAllMessages(fresh);
        void writeMessageListCache(userId, selectedAccount, filterType, fresh);
      } else {
        setAllMessages((prev: MessageListItem[]) => {
          const merged = Array.from(
            new Map(
              [...prev.filter(m => messageMatchesFolder(m, selectedAccount, filterType)), ...messagesData.messages].map((message) => [
                `${message.type}:${message.id}`,
                message,
              ] as const),
            ).values(),
          ).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

          void writeMessageListCache(userId, selectedAccount, filterType, merged);
          return merged;
        });
      }
      setIsLoadingMore(false);
    }
  }, [filterType, isSearchMode, mailboxCacheKey, messagesData, offset, selectedAccount, userId]);

  useEffect(() => {
    let active = true;
    searchGeneration.current++;
    setIsSearchMode(false);
    const currentServerMessages = messagesData?.messages;
    serverDataAppliedKeyRef.current = currentServerMessages ? mailboxCacheKey : null;
    setOffset(0);
    setSelectedMessageId(null);
    setAllMessages([]);

    if (!selectedAccount) return () => undefined;

    if (currentServerMessages) {
      setAllMessages(currentServerMessages);
      void writeMessageListCache(userId, selectedAccount, filterType, currentServerMessages);
      return () => {
        active = false;
      };
    }

    void readMessageListCache(userId, selectedAccount, filterType).then((cachedMessages) => {
      if (
        active &&
        serverDataAppliedKeyRef.current !== mailboxCacheKey &&
        cachedMessages.length > 0
      ) {
        setAllMessages(cachedMessages);
      }
    });

    return () => {
      active = false;
    };
  }, [cacheRestoreVersion, filterType, mailboxCacheKey, selectedAccount, userId]);

  const loadMore = useCallback(() => {
    if (!isLoading && !isLoadingMore && messagesData?.hasMore && !isFetching) {
      setIsLoadingMore(true);
      setOffset((previousOffset) =>
        previousOffset === 0
          ? Math.max(pageSize, Math.floor(allMessages.length / pageSize) * pageSize)
          : previousOffset + pageSize,
      );
    }
  }, [allMessages.length, isLoading, isLoadingMore, messagesData?.hasMore, isFetching, pageSize]);

  // Email accounts are now loaded from server-side props

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          loadMore();
        }
      },
      { threshold: 0.1 },
    );

    const currentTarget = observerTarget.current;
    if (currentTarget) {
      observer.observe(currentTarget);
    }

    return () => {
      if (currentTarget) {
        observer.unobserve(currentTarget);
      }
    };
  }, [loadMore]);

  useEffect(() => {
    if (emailAccounts.length > 0) {
      setOffset(0);
    }
  }, [selectedAccount, emailAccounts]);

  useEffect(() => {
    if (!currentEmployee || emailAccounts.length === 0) return;

    const channels: any[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running = false;
    let pending = false;
    let disposed = false;
    const reloadCounts = () => {
      if (disposed || timer) return;
      if (running) { pending = true; return; }
      timer = setTimeout(async () => {
        timer = undefined;
        running = true;
        try { await refetchUnreadCounts(); }
        finally {
          running = false;
          if (pending) { pending = false; reloadCounts(); }
        }
      }, 300);
    };

    // Contact form tylko jeśli ma dostęp (albo manage)
    if (hasContactFormAccess || canManage) {
      channels.push(
        supabase
          .channel('contact_messages_changes')
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'contact_messages' },
            () => {
              refetchDebounced();
              reloadCounts();
            },
          )
          .subscribe(),
      );
    }

    // Sent/Received zawsze (bo to “poczta”)
    channels.push(
      supabase
        .channel('sent_emails_changes')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'sent_emails' }, () => {
          if (selectedAccount !== 'contact_form') refetchDebounced();
        })
        .subscribe(),
    );

    channels.push(
      supabase
        .channel('received_emails_changes')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'received_emails' }, () => {
          if (selectedAccount !== 'contact_form') refetchDebounced();
          reloadCounts();
        })
        .subscribe(),
    );

    channels.push(supabase.channel('mail-sales-status')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks', filter: 'is_inquiry=eq.true' }, refetchDebounced)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'email_ai_qualifications' }, refetchDebounced)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'inquiry_email_links' }, refetchDebounced)
      .subscribe());
    const catchUp = () => { if (document.visibilityState === 'visible') refetchDebounced(); };
    window.addEventListener('focus', catchUp);
    document.addEventListener('visibilitychange', catchUp);
    return () => {
      disposed = true;
      window.removeEventListener('focus', catchUp);
      document.removeEventListener('visibilitychange', catchUp);
      clearTimeout(timer);
      channels.forEach((ch) => supabase.removeChannel(ch));
    };
  }, [
    currentEmployee,
    emailAccounts.length,
    selectedAccount,
    refetchDebounced,
    hasContactFormAccess,
    canManage,
    refetchUnreadCounts,
  ]);

  const openMessageInNewWindow = (message: MessageListItem) => {
    window.open(
      `/crm/messages/${message.id}?type=${message.type}`,
      '_blank',
      'noopener,noreferrer',
    );
  };

  const handleMessageClick = async (
    messageId: string,
    messageType: MessageType,
    isRead: boolean,
  ) => {
    setSelectedMessageId(messageId);
    await markMessageRead(messageId, messageType, isRead);
  };

  /** Odczytana po wyświetleniu w podglądzie (także najnowsza wiadomość zwiniętego wątku). */
  const markMessageRead = async (messageId: string, messageType: MessageType, isRead: boolean) => {
    if (!isRead && (messageType === 'contact_form' || messageType === 'received')) {
      // Natychmiastowy feedback. Błąd zewnętrznego IMAP nie powinien
      // przywracać wiadomości do stanu nieprzeczytanego w CRM.
      setAllMessages((previous) => {
        const next = previous.map((message) =>
          message.id === messageId ? { ...message, isRead: true } : message,
        );
        if (!isSearchMode) {
          void writeMessageListCache(userId, selectedAccount, filterType, next);
        }
        return next;
      });

      try {
        await markAsRead({ id: messageId, type: messageType }).unwrap();
      } catch (error) {
        console.error('Error marking message as read:', error);
        showSnackbar('Wiadomość odczytana w CRM; synchronizacja poczty zostanie ponowiona', 'warning');
      }
    }
  };

  const loadCompleteMessage = async (message: MessageListItem | MessageDetails) => {
    if ('body' in message && 'originalData' in message) return message as MessageDetails;
    if (message.type === 'draft') throw new Error('Draft cannot be used as reply context');
    return getMessageDetails({ id: message.id, type: message.type }).unwrap();
  };

  const handleReply = async (message: MessageListItem | MessageDetails) => {
    try {
      const completeMessage = await loadCompleteMessage(message);
      setReplyToMessage(completeMessage);
      setForwardMessage(null);
      setForwardAttachments([]);
      setShowNewMessageModal(true);
    } catch (error) {
      console.error('Error loading reply context:', error);
      showSnackbar('Nie udało się pobrać pełnej treści wiadomości', 'error');
    }
  };

  /** „Przekaż” (odebrana i wysłana): oryginał pod treścią, jego załączniki w załącznikach, w wątku przez `References`. */
  const handleForward = async (message: MessageListItem | MessageDetails) => {
    if (preparingForward) return;
    setPreparingForward(true);
    try {
      const completeMessage = await loadCompleteMessage(message);
      let files: File[] = [];
      if (completeMessage.type === 'received' || completeMessage.type === 'sent') {
        try {
          const result = await messageAttachmentFiles(completeMessage.type, completeMessage.id);
          files = result.files;
          if (result.note) showSnackbar(result.note, 'warning');
        } catch (error) {
          showSnackbar(error instanceof Error ? error.message : 'Nie udało się dołączyć załączników przekazywanej wiadomości', 'warning');
        }
      }
      setForwardAttachments(files);
      setForwardMessage(completeMessage);
      setReplyToMessage(null);
      setShowNewMessageModal(true);
    } catch (error) {
      console.error('Error loading forward context:', error);
      showSnackbar('Nie udało się pobrać pełnej treści wiadomości', 'error');
    } finally {
      setPreparingForward(false);
    }
  };

  const handleStar = async (messageId: string, isStarred: boolean) => {
    try {
      await toggleStar({ id: messageId, isStarred }).unwrap();
      showSnackbar(isStarred ? 'Usunięto gwiazdkę' : 'Oznaczono gwiazdką', 'success');
    } catch (error) {
      console.error('Error toggling star:', error);
      showSnackbar('Błąd podczas oznaczania wiadomości', 'error');
    }
  };

  const handleArchive = async (message: any) => {
    showSnackbar('Funkcja archiwizacji będzie wkrótce dostępna', 'info');
  };

  const handleAssign = (
    messageId: string,
    messageType: 'contact_form' | 'received',
    assignedTo: string | null,
  ) => {
    const linked = allMessages.find(m => m.id === messageId && m.type === messageType)?.sales?.inquiries;
    if (linked?.length) { router.push(`/crm/inquiries/${linked[0].id}`); return; }
    setMessageToAssign({ id: messageId, type: messageType, assignedTo });
    setShowAssignModal(true);
  };

  const handleDelete = async (messageId: string, messageType: string, restore = false) => {
    if (trashBusy.current) return;
    const confirmed = await showConfirm({
      title: restore ? 'Przywróć wiadomość' : 'Przenieś wiadomość do kosza',
      message: messageType === 'contact_form' ? 'Wiadomość można przywrócić z kosza CRM.' : 'Zmiana zostanie zsynchronizowana z serwerem pocztowym, również w Thunderbirdzie. Wiadomość nie zostanie trwale usunięta.',
      confirmText: restore ? 'Przywróć' : 'Przenieś do kosza',
      cancelText: 'Anuluj',
    });

    if (!confirmed) return;

    try {
      trashBusy.current = true;
      await (restore ? restoreMessage : deleteMessage)({ id: messageId, type: messageType as MessageType }).unwrap();
      setAllMessages((previous) => {
        const next = previous.filter(
          (message) => !(message.id === messageId && message.type === messageType),
        );
        if (!isSearchMode) {
          void writeMessageListCache(userId, selectedAccount, filterType, next);
        }
        return next;
      });
      showSnackbar(restore ? 'Wiadomość została przywrócona' : 'Wiadomość została przeniesiona do kosza', 'success');
      if (selectedMessageId === messageId) {
        setSelectedMessageId(null);
      }
    } catch (error) {
      console.error('Error deleting message:', error);
      showSnackbar((error as { error?: string })?.error || 'Nie udało się potwierdzić zmiany wiadomości.', 'error');
    } finally { trashBusy.current = false; }
  };

  const handleMove = async (messageId: string) => {
    showSnackbar('Funkcja przenoszenia będzie wkrótce dostępna', 'info');
  };

  /** Spam: odebrana wiadomość w skrzynce, którą pracownik może porządkować (te same uprawnienia co kosz). */
  const canSpamMessage = (message: { type: string; email_account_id?: string | null; isDeleted?: boolean }) =>
    message.type === 'received' && !message.isDeleted && Boolean(message.email_account_id && trashMailboxIds.includes(message.email_account_id));
  const [spamSendersAccount, setSpamSendersAccount] = useState<string | null>(null);
  /** Po „Oznacz jako spam” / „To nie spam” wiadomość znika z bieżącego folderu; inne od tego nadawcy — po odświeżeniu listy. */
  const dropFromFolder = (messageId: string) => {
    setAllMessages((previous) => {
      const next = previous.filter((message) => !(message.id === messageId && message.type === 'received'));
      if (!isSearchMode) void writeMessageListCache(userId, selectedAccount, filterType, next);
      return next;
    });
    if (selectedMessageId === messageId) setSelectedMessageId(null);
    refetchDebounced();
    void refetchUnreadCounts();
  };
  const spam = useMessageSpam({
    accounts: emailAccounts,
    onMarked: (target) => dropFromFolder(target.id),
    onRestored: (target) => dropFromFolder(target.id),
  });

  const [inquiryMessage, setInquiryMessage] = useState<MessageListItem | null>(null);
  const [taskMessage, setTaskMessage] = useState<MessageDetails | null>(null);
  const canCreateTasks = canCreateInModule('tasks');

  const handleCreateInquiry = (message: MessageListItem) => {
    if (message.sales?.inquiries.length === 1 && !canClaimMessageInquiry(message.sales)) { router.push(`/crm/inquiries/${message.sales.inquiries[0].id}`); return; }
    setInquiryMessage(message);
  };

  /** Po zapisie zapytania z wiadomości: świeże powiązanie w liście (etykieta lejka) i odświeżenie skrzynki. */
  const refreshMessageSales = async (source: MessageListItem) => {
    const context = await readMessageSalesContext(supabase, [source]);
    const sales = context[`${source.type}:${source.id}`];
    setAllMessages(previous => previous.map(item => item.id === source.id && item.type === source.type ? { ...item, sales } : item));
    refetchDebounced();
  };

  /** „Dodaj do zapytań i przypisz mnie” jednym kliknięciem — opiekunem zostaje zalogowany pracownik. */
  const handleQuickInquiry = async (message: MessageListItem) => {
    if (!currentEmployee?.id) { setInquiryMessage(message); return; }
    try {
      const result = await addMessageInquiryAsMe(message, currentEmployee.id);
      showSnackbar(result.feedback, result.assigned ? 'success' : 'warning');
      await refreshMessageSales(message);
    } catch (error) {
      showSnackbar((error as { message?: string })?.message || 'Nie udało się utworzyć zapytania', 'error');
    }
  };

  const handleCreateTask = async (message: MessageListItem | MessageDetails) => {
    try {
      const completeMessage = await loadCompleteMessage(message);
      setTaskMessage(completeMessage);
    } catch (error) {
      console.error('Error loading message task context:', error);
      showSnackbar('Nie udało się pobrać treści wiadomości do zadania', 'error');
    }
  };

  const fetchEmailsFromServer = async () => {
    if (!currentEmployee) {
      showSnackbar('Musisz być zalogowany', 'error');
      return;
    }

    if (selectedAccount === 'all' || selectedAccount === 'contact_form') {
      showSnackbar('Wybierz konkretne konto email', 'warning');
      return;
    }

    try {
      showSnackbar('Pobieranie wiadomości z serwera...', 'info');

      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) return;

      const apiUrl = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/fetch-emails`;

      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          emailAccountId: selectedAccount,
        }),
      });

      const result = await response.json();

      if (result.success) {
        showSnackbar(`Pobrano ${result.count || 0} nowych wiadomości`, 'success');
        await revalidateMessages();
        refetchDebounced();
        router.refresh();
      } else {
        showSnackbar(`Błąd: ${result.error}`, 'error');
      }
    } catch (error) {
      console.error('Error fetching emails:', error);
      showSnackbar('Nie udało się pobrać wiadomości', 'error');
    }
  };

  const handleSendNewMessage = async (data: {
    to: string;
    subject: string;
    body: string;
    bodyHtml: string;
    attachments?: File[];
    fromAccountId?: string;
    cc?: string;
    bcc?: string;
    scheduledAt?: string | null;
  }) => {
    const accountToUse = data.fromAccountId || selectedAccount;
    if (!sendingAccounts.some(account => account.id === accountToUse)) throw new Error('Nie masz uprawnień do wysyłania z tej skrzynki.');

    if (!accountToUse || accountToUse === 'all' || accountToUse === 'contact_form') {
      showSnackbar('Wybierz konto email do wysłania', 'warning');
      return;
    }

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        showSnackbar('Musisz być zalogowany', 'error');
        return;
      }

      const attachmentsBase64 = [];
      if (data.attachments && data.attachments.length > 0) {
        for (const file of data.attachments) {
          try {
            const arrayBuffer = await file.arrayBuffer();
            const base64 = btoa(
              new Uint8Array(arrayBuffer).reduce(
                (data, byte) => data + String.fromCharCode(byte),
                '',
              ),
            );
            attachmentsBase64.push({
              filename: file.name,
              content: base64,
              contentType: file.type || 'application/octet-stream',
            });
          } catch (err) {
            console.error('Error converting attachment:', err);
            showSnackbar(`Błąd konwersji załącznika: ${file.name}`, 'warning');
          }
        }
      }

      // Wątek: odpowiedź (na odebraną albo własną wysłaną wiadomość) — `In-Reply-To` i `References`; przekazanie — `References`.
      const { inReplyTo, references } = replyToMessage
        ? mailThreadHeaders(replyToMessage, 'reply')
        : forwardMessage
          ? mailThreadHeaders(forwardMessage, 'forward')
          : { inReplyTo: undefined, references: undefined };

      const result = await dispatchCrmEmail({
        accessToken: session.access_token,
        functionName: 'send-email',
        scheduledAt: data.scheduledAt,
        metadata: { entityType: 'message', actionUrl: '/crm/messages' },
        payload: {
          emailAccountId: accountToUse,
          to: data.to,
          cc: data.cc,
          bcc: data.bcc,
          subject: data.subject,
          body: data.bodyHtml,
          attachments: attachmentsBase64,
          messageId: replyToMessage?.type === 'contact_form' ? replyToMessage.id : undefined,
          inReplyTo,
          references,
        },
      });

      if (result.success) {
        showSnackbar(
          result.scheduled && result.scheduledAt
            ? `Wiadomość zostanie wysłana ${formatScheduledEmailDate(result.scheduledAt)}`
            : 'Wiadomość wysłana!',
          'success',
        );
        setShowNewMessageModal(false);
        setReplyToMessage(null);
        setForwardMessage(null);
        setForwardAttachments([]);
        await revalidateMessages();
        refetchDebounced();
        router.refresh();
      } else {
        showSnackbar(`Błąd: ${result.error}`, 'error');
      }
    } catch (error) {
      console.error('Error sending message:', error);
      showSnackbar('Nie udało się wysłać wiadomości', 'error');
    }
  };

  const filteredMessages = useMemo(() => {
    const scoped = allMessages.filter(m => messageMatchesFolder(m, selectedAccount, filterType));
    if (!searchQuery) return scoped;

    const query = searchQuery.toLowerCase();
    return scoped.filter((msg) => {
      return (
        (msg.from || '').toLowerCase().includes(query) ||
        (msg.to || '').toLowerCase().includes(query) ||
        (msg.subject || '').toLowerCase().includes(query) ||
        (msg.preview || '').toLowerCase().includes(query)
      );
    });
  }, [allMessages, searchQuery, selectedAccount, filterType]);

  // Zwinięty wątek (u359): kliknięcie wiadomości na górze wątku pokazuje w podglądzie najnowszą wiadomość wątku, jak Thunderbird;
  // zaznaczony zostaje wiersz wątku. Ważne, dopóki zaznaczony jest ten wątek.
  const [threadPreview, setThreadPreview] = useState<{ root: string; shown: string } | null>(null);
  const shownMessageId = threadPreview && threadPreview.root === selectedMessageId ? threadPreview.shown : selectedMessageId;
  const selectedMessage = useMemo(
    () => allMessages.find((message) => message.id === shownMessageId)
      || allMessages.find((message) => message.id === selectedMessageId) || null,
    [allMessages, shownMessageId, selectedMessageId],
  );

  // Wątki jak w Thunderbirdzie (`src/lib/CRM/messages/mailThreads.ts`): wiadomość, która zaczęła rozmowę, a pod nią
  // „N odpowiedzi ⌄”; po rozwinięciu odpowiedzi wcięte pod spodem. Wątki od najnowszej wiadomości.
  const ownMailAddresses = useMemo(
    () => (accountsData?.accounts || []).map((account) => account.email_address).filter(Boolean),
    [accountsData?.accounts],
  );
  const messageThreads = useMemo(
    () => groupMailThreads<ListedMessage>(
      filteredMessages.map((message) => ({ ...message, key: `${message.type}:${message.id}` })),
      ownMailAddresses,
    ),
    [filteredMessages, ownMailAddresses],
  );
  // Ręcznie rozwinięte / zwinięte wątki; domyślnie zwinięty, chyba że zaznaczona jest odpowiedź z wątku.
  const [threadOpen, setThreadOpen] = useState<Record<string, boolean>>({});
  const isThreadOpen = (thread: MailThread<ListedMessage>) =>
    threadOpen[thread.key] ?? thread.replies.some((reply) => reply.id === selectedMessageId);
  const toggleThread = (thread: MailThread<ListedMessage>) => {
    const open = isThreadOpen(thread);
    setThreadOpen((previous) => ({ ...previous, [thread.key]: !open }));
    // Zwinięcie wątku z zaznaczoną odpowiedzią zaznacza wiadomość na górze wątku (jak Thunderbird).
    if (open && thread.replies.some((reply) => reply.id === selectedMessageId)) {
      void handleMessageClick(thread.root.id, thread.root.type, thread.root.isRead);
    }
    // Rozwinięcie wątku, którego najnowsza wiadomość jest w podglądzie — zaznaczenie przechodzi na nią.
    if (!open && selectedMessageId === thread.root.id && shownMessageId && shownMessageId !== thread.root.id) {
      setThreadPreview(null);
      setSelectedMessageId(shownMessageId);
    }
  };
  /** Wiersz listy: zwinięty wątek — podgląd najnowszej wiadomości wątku; pozostałe — ta wiadomość. */
  const openMessageRow = (message: MessageListItem, thread?: MailThread<ListedMessage>) => {
    if (thread && thread.replies.length > 0 && message.id === thread.root.id && !isThreadOpen(thread)) {
      const latest = thread.latest;
      setThreadPreview({ root: message.id, shown: latest.id });
      setSelectedMessageId(message.id);
      void markMessageRead(latest.id, latest.type, latest.isRead);
      return;
    }
    setThreadPreview(null);
    void handleMessageClick(message.id, message.type, message.isRead);
  };

  const formatDate = (date: string) => {
    const messageDate = new Date(date);
    const now = new Date();
    if (Number.isNaN(messageDate.getTime())) return 'Brak daty';
    const timeZone = 'Europe/Warsaw';
    const calendarDay = (value: Date) => {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      }).formatToParts(value);
      const part = (type: string) => Number(parts.find(item => item.type === type)?.value);
      return Date.UTC(part('year'), part('month') - 1, part('day'));
    };
    // Calendar days, not elapsed 24-hour windows (also correct across DST).
    const days = Math.round((calendarDay(now) - calendarDay(messageDate)) / 86400000);
    const time = messageDate.toLocaleTimeString('pl-PL', { timeZone, hour: '2-digit', minute: '2-digit' });

    if (days === 0) {
      return time;
    } else if (days === 1) {
      return `wczoraj o ${time}`;
    } else if (days === 2) {
      return `przedwczoraj o ${time}`;
    } else if (days > 2 && days < 7) {
      return `${days} dni temu`;
    } else {
      return `${messageDate.toLocaleDateString('pl-PL', { timeZone })}, ${time}`;
    }
  };

  const getTypeLabel = (type: string) => {
    switch (type) {
      case 'contact_form':
        return { label: 'Formularz', color: 'bg-blue-500' };
      case 'sent':
        return { label: 'Wysłane', color: 'bg-green-500' };
      case 'received':
        return { label: 'Odebrane', color: 'bg-purple-500' };
      case 'draft':
        return { label: 'Wersja robocza', color: 'bg-yellow-500' };
      default:
        return { label: type, color: 'bg-gray-500' };
    }
  };

  if (!canView && !canManage) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0f1119]">
        <div className="text-center">
          <Mail className="mx-auto mb-4 h-16 w-16 text-[#e5e4e2]/20" />
          <h2 className="mb-2 text-2xl font-bold text-white">Brak dostępu</h2>
          <p className="text-[#e5e4e2]/60">Nie masz uprawnień do przeglądania wiadomości.</p>
        </div>
      </div>
    );
  }

  if (isLoadingAccounts) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0f1119]">
        <div className="text-center">
          <Loader2 className="mx-auto mb-4 h-16 w-16 animate-spin text-[#d3bb73]" />
          <p className="text-[#e5e4e2]/60">Ładowanie kont email...</p>
        </div>
      </div>
    );
  }

  if (emailAccounts.length === 0 && currentEmployee) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0f1119]">
        <div className="mx-auto max-w-md p-6 text-center">
          <Mail className="mx-auto mb-4 h-16 w-16 text-[#e5e4e2]/20" />
          <h2 className="mb-2 text-2xl font-bold text-white">Brak kont email</h2>
          <p className="mb-4 text-[#e5e4e2]/60">
            {canManage
              ? 'Nie masz jeszcze skonfigurowanych kont email. Przejdź do ustawień pracownika, aby dodać konto.'
              : 'Nie masz skonfigurowanych kont email. Skontaktuj się z administratorem, aby uzyskać dostęp do poczty.'}
          </p>
          {canManage && (
            <button
              onClick={() => (window.location.href = `/crm/employees/${currentEmployee.id}`)}
              className="rounded-lg bg-[#d3bb73] px-6 py-3 text-[#1c1f33] transition-colors hover:bg-[#c5ad65]"
            >
              Przejdź do ustawień
            </button>
          )}
        </div>
      </div>
    );
  }

  // Show loader while loading accounts
  if (isLoadingAccounts) {
    return (
      <div className="flex min-h-[600px] items-center justify-center">
        <div className="text-center">
          <Loader2 className="mx-auto h-12 w-12 animate-spin text-[#d3bb73]" />
          <p className="mt-4 text-[#e5e4e2]/60">Ładowanie kont email...</p>
        </div>
      </div>
    );
  }

  // Show error if accounts failed to load
  if (isAccountsError) {
    return (
      <div className="flex min-h-[600px] items-center justify-center">
        <div className="text-center">
          <p className="text-red-400">Błąd ładowania kont email</p>
          <button
            onClick={() => window.location.reload()}
            className="mt-4 rounded-lg bg-[#d3bb73] px-4 py-2 text-sm font-medium text-[#0f1119] hover:bg-[#c5ad65]"
          >
            Odśwież stronę
          </button>
        </div>
      </div>
    );
  }

  const renderMessageRow = (message: MessageListItem, thread?: MailThread<ListedMessage>) => {
    const typeInfo = message.spamAt ? { label: 'Spam', color: 'bg-red-700' } : getTypeLabel(message.type);
    const isSelected = selectedMessageId === message.id;
    return (
      <div
        key={message.id}
        role="button"
        tabIndex={0}
        title="Kliknij, aby wyświetlić podgląd. Kliknij dwukrotnie, aby otworzyć w nowej karcie."
        onClick={() => openMessageRow(message, thread)}
        onDoubleClick={() => openMessageInNewWindow(message)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') openMessageRow(message, thread);
        }}
        className={`cursor-default px-2.5 py-2 outline-none transition-colors hover:bg-[#d3bb73]/10 focus-visible:bg-[#d3bb73]/10 ${
          isSelected
            ? 'bg-[#d3bb73]/15 shadow-[inset_3px_0_0_#d3bb73]'
            : !message.isRead
              ? 'bg-[#d3bb73]/[0.07] shadow-[inset_3px_0_0_rgba(211,187,115,0.45)]'
              : ''
        }`}
      >
        <div className="mb-0.5 flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span
                className={`truncate text-[13px] leading-4 ${message.isRead ? 'font-normal text-[#e5e4e2]/75' : 'font-semibold text-white'}`}
                title={message.type === 'sent' ? `Do: ${message.to?.trim() || 'Nie podano odbiorcy'}` : message.from}
              >
                {message.type === 'sent' ? `Do: ${message.to?.trim() || 'Nie podano odbiorcy'}` : message.from}
              </span>
              {/* Opiekun zapytania z lejka — przy nadawcy / adresacie; po najechaniu imię, wiadomość i profil. */}
              <MessageOwnerAvatars sales={message.sales} size={18} currentEmployeeId={currentEmployee?.id} />
              {/* Oznaki oszustwa z nadawcy i tematu (`mailSafety.ts`) — szczegóły w podglądzie („Sprawdź wiadomość”). */}
              {message.safety && (
                <span
                  className={`inline-flex shrink-0 ${message.safety.level === 'dangerous' ? 'text-red-400' : 'text-amber-300'}`}
                  title={[message.safety.title, ...message.safety.reasons].join('\n')}
                  aria-label={message.safety.title}
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                </span>
              )}
              {!message.isRead && (
                <span
                  className="h-2 w-2 shrink-0 rounded-full bg-[#d3bb73] shadow-[0_0_0_3px_rgba(211,187,115,0.2)]"
                  title="Nieprzeczytana"
                  aria-label="Nieprzeczytana"
                />
              )}
            </div>
            <p className={`truncate text-[11px] leading-4 ${message.isRead ? 'text-[#e5e4e2]/55' : 'font-medium text-[#d3bb73]'}`}>
              {translateSubject(message.subject)}
            </p>
          </div>
          <div
            className="ml-1 flex shrink-0 items-center gap-0.5"
            onClick={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
          >
            <span className={`whitespace-nowrap text-[9px] leading-4 ${message.isRead ? 'text-[#e5e4e2]/45' : 'font-semibold text-[#d3bb73]'}`}
              title={new Date(message.date).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw' })}>
              {formatDate(message.date)}
            </span>
            {(message.type === 'contact_form' || message.type === 'received' || message.type === 'sent') && (
              <MessageActionsMenu
                messageId={message.id}
                messageType={message.type}
                isStarred={message.isStarred}
                onReply={() => handleReply(message)}
                onForward={
                  message.type === 'received' || message.type === 'sent'
                    ? () => handleForward(message)
                    : undefined
                }
                onAssign={() =>
                  handleAssign(
                    message.id,
                    message.type as 'contact_form' | 'received',
                    message.assigned_to || null,
                  )
                }
                onDelete={() => handleDelete(message.id, message.type)}
                onMove={() => handleMove(message.id)}
                onCreateInquiry={() => handleCreateInquiry(message)}
                onCreateTask={
                  canCreateTasks
                    ? () => void handleCreateTask(message)
                    : undefined
                }
                onStar={
                  message.type === 'received'
                    ? () => handleStar(message.id, message.isStarred)
                    : undefined
                }
                onArchive={
                  message.type === 'received'
                    ? () => handleArchive(message)
                    : undefined
                }
                canManage={canManage}
                canTrash={canTrashMessage(message)}
                isDeleted={filterType === 'trash' || message.isDeleted}
                onRestore={() => handleDelete(message.id, message.type, true)}
                isSpam={Boolean(message.spamAt)}
                onSpam={canSpamMessage(message) ? () => spam.requestSpam(message) : undefined}
                onNotSpam={canSpamMessage(message) ? () => { void spam.notSpam(message); } : undefined}
              />
            )}
          </div>
        </div>
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] leading-3 ${typeInfo.color} text-white`}
          >
            {typeInfo.label}
          </span>
          {!message.sales?.inquiries.length && message.assigned_employee && (
            <span className="max-w-[110px] shrink-0 truncate rounded border border-purple-500/25 bg-purple-500/15 px-1.5 py-0.5 text-[9px] leading-3 text-purple-300">
              {message.assigned_employee.name} {message.assigned_employee.surname}
            </span>
          )}
          <MessageSalesBadge compact sales={message.sales} onOpen={id => router.push(`/crm/inquiries/${id}`)} />
          <p className="min-w-0 flex-1 truncate text-[10px] leading-4 text-[#e5e4e2]/40">
            {message.preview}
          </p>
        </div>
        {thread && thread.replies.length > 0 && (() => {
          const open = isThreadOpen(thread);
          return (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                toggleThread(thread);
              }}
              onDoubleClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => event.stopPropagation()}
              aria-expanded={open}
              title={open ? 'Zwiń wątek' : 'Rozwiń wątek'}
              className="mt-1 inline-flex items-center gap-1 rounded px-1 py-0.5 text-[10px] leading-4 text-[#e5e4e2]/55 transition-colors hover:bg-[#d3bb73]/10 hover:text-[#e5e4e2]"
            >
              <MessagesSquare className="h-3 w-3" />
              {mailThreadRepliesLabel(thread.replies.length)}
              {!open && thread.unreadReplies > 0 && (
                <span className="font-semibold text-[#d3bb73]">· {mailThreadUnreadLabel(thread.unreadReplies)}</span>
              )}
              <ChevronDown className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>
          );
        })()}
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 overflow-hidden bg-[#0f1119]">
      <div className="hidden h-full min-h-0 w-64 shrink-0 overflow-hidden lg:block">
        <MessagesSidebar
          emailAccounts={emailAccounts}
          selectedAccount={selectedAccount}
          setSelectedAccount={setSelectedAccount}
          filterType={filterType}
          setFilterType={setFilterType}
          hasContactFormAccess={hasContactFormAccess}
          canManage={canManage}
          unreadCounts={unreadCounts}
          onMarkAllRead={handleMarkAllRead}
          markingAccountId={markingAccountId}
          markedCount={markedCount}
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col p-2.5 sm:p-4">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] shadow-xl">
          <div className="shrink-0 border-b border-[#d3bb73]/20 p-3 sm:p-4">
            <div className="mb-3 flex items-center justify-between sm:mb-4">
              <div>
                <h1 className="mb-0.5 text-xl font-bold text-white sm:text-2xl">
                  Wiadomości
                </h1>
                <p className="text-xs text-[#e5e4e2]/60 sm:text-sm">
                  {canManage ? 'Zarządzaj komunikacją z klientami' : 'Przeglądaj wiadomości email'}
                </p>
              </div>
              {(canManage || canSend) && (
                <ResponsiveActionBar
                  actions={[
                    ...(canSend ? [{
                      label: 'Wyślij e-mail',
                      onClick: () => setShowNewMessageModal(true),
                      icon: <Plus className="h-5 w-5" />,
                    }] : []),
                    ...(canManage ? [{
                      label: 'Pobierz z serwera',
                      onClick: fetchEmailsFromServer,
                      icon: <Inbox className="h-5 w-5" />,
                    }] : []),
                  ]}
                />
              )}
            </div>

            {/* DESKTOP search row */}
            <div className="hidden items-center gap-4 sm:flex">
              {/* Email account selector */}
              <div className="w-64 shrink-0">
                <select
                  value={selectedAccount}
                  onChange={(e) => setSelectedAccount(e.target.value)}
                  className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-3 py-2 text-sm text-white focus:border-[#d3bb73] focus:outline-none"
                >
                  {emailAccounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.display_name || account.email_address}
                    </option>
                  ))}
                </select>
              </div>

              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-[#e5e4e2]/40" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && searchQuery.trim()) handleAdvancedSearch();
                  }}
                  placeholder="Szukaj..."
                  className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] py-2 pl-10 pr-3 text-sm text-white placeholder-[#e5e4e2]/40 focus:border-[#d3bb73] focus:outline-none"
                />
              </div>

              <div className="flex gap-2">
                <button
                  onClick={() => setShowAdvancedSearch(!showAdvancedSearch)}
                  className={`flex items-center gap-2 rounded-lg px-3 py-2 transition-colors ${
                    showAdvancedSearch
                      ? 'bg-[#d3bb73] text-[#1c1f33]'
                      : 'bg-[#d3bb73]/20 text-[#d3bb73] hover:bg-[#d3bb73]/30'
                  }`}
                  title="Zaawansowane wyszukiwanie"
                >
                  <Calendar className="h-5 w-5" />
                </button>

                {isSearchMode && (
                  <button
                    onClick={handleClearSearch}
                    className="flex items-center gap-2 rounded-lg bg-red-500/20 px-3 py-2 text-red-400 transition-colors hover:bg-red-500/30"
                    title="Wyczyść wyszukiwanie"
                  >
                    <X className="h-5 w-5" />
                  </button>
                )}

                {canManage && (
                  <button
                    onClick={fetchEmailsFromServer}
                    disabled={
                      isLoading || selectedAccount === 'all' || selectedAccount === 'contact_form'
                    }
                    className="flex items-center gap-2 rounded-lg bg-blue-500/20 px-3 py-2 text-blue-400 transition-colors hover:bg-blue-500/30 disabled:cursor-not-allowed disabled:opacity-50"
                    title="Pobierz nowe wiadomości z serwera email"
                  >
                    <Inbox className="h-5 w-5" />
                    <span className="hidden lg:inline">Pobierz z serwera</span>
                  </button>
                )}

                <button
                  onClick={() => (isSearchMode ? handleClearSearch() : refetchDebounced())}
                  disabled={isLoading}
                  className="rounded-lg bg-[#d3bb73]/20 px-3 py-2 text-[#d3bb73] transition-colors hover:bg-[#d3bb73]/30 disabled:opacity-50"
                  title="Odśwież"
                >
                  <RefreshCw className={`h-5 w-5 ${isLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {/* MOBILE compact row */}
            <div className="flex items-center justify-between gap-2 sm:hidden">
              <div className="flex items-center gap-2">
                {/* lupka -> modal search */}
                <button
                  onClick={() => setShowMobileSearch(true)}
                  className="rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] p-2 text-[#e5e4e2]/80 hover:text-[#e5e4e2]"
                  title="Szukaj"
                >
                  <Search className="h-5 w-5" />
                </button>

                {/* filtry -> modal */}
                <button
                  onClick={() => setShowMobileFilters(true)}
                  className="rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] p-2 text-[#e5e4e2]/80 hover:text-[#e5e4e2]"
                  title="Filtry"
                >
                  <SlidersHorizontal className="h-5 w-5" />
                </button>

                {/* advanced toggle (opcjonalnie w mobile) */}
                <button
                  onClick={() => setShowAdvancedSearch(!showAdvancedSearch)}
                  className={`rounded-lg p-2 transition-colors ${
                    showAdvancedSearch
                      ? 'bg-[#d3bb73] text-[#1c1f33]'
                      : 'bg-[#d3bb73]/20 text-[#d3bb73]'
                  }`}
                  title="Zaawansowane"
                >
                  <Calendar className="h-5 w-5" />
                </button>

                {isSearchMode && (
                  <button
                    onClick={handleClearSearch}
                    className="rounded-lg bg-red-500/20 p-2 text-red-400 hover:bg-red-500/30"
                    title="Wyczyść wyszukiwanie"
                  >
                    <X className="h-5 w-5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                {canManage && (
                  <button
                    onClick={fetchEmailsFromServer}
                    disabled={
                      isLoading || selectedAccount === 'all' || selectedAccount === 'contact_form'
                    }
                    className="rounded-lg bg-blue-500/20 p-2 text-blue-400 disabled:opacity-50"
                    title="Pobierz z serwera"
                  >
                    <Inbox className="h-5 w-5" />
                  </button>
                )}

                <button
                  onClick={() => (isSearchMode ? handleClearSearch() : refetchDebounced())}
                  disabled={isLoading}
                  className="rounded-lg bg-[#d3bb73]/20 p-2 text-[#d3bb73] disabled:opacity-50"
                  title="Odśwież"
                >
                  <RefreshCw className={`h-5 w-5 ${isLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>
          </div>

          <div className="flex min-h-0 flex-1 overflow-hidden">
            <div
              className={`${
                selectedMessage ? 'hidden lg:flex' : 'flex'
              } min-h-0 w-full shrink-0 flex-col border-r border-[#d3bb73]/15 lg:w-[390px] xl:w-[430px] 2xl:w-[480px]`}
            >
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                {filterType === 'spam' && !isSearchMode && (
                  <div className="flex flex-wrap items-center gap-2 border-b border-[#d3bb73]/10 bg-red-500/[0.06] px-3 py-2 text-[11px] text-[#e5e4e2]/65">
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-red-300" />
                    <span className="min-w-0 flex-1">Wiadomości w Spamie są usuwane automatycznie po {SPAM_RETENTION_DAYS} dniach.</span>
                    {selectedAccount !== 'all' && selectedAccount !== 'contact_form' && trashMailboxIds.includes(selectedAccount) && (
                      <button
                        type="button"
                        onClick={() => setSpamSendersAccount(selectedAccount)}
                        className="rounded-md bg-white/5 px-2 py-1 text-[11px] text-[#d3bb73] hover:bg-white/10"
                      >
                        Zablokowani nadawcy
                      </button>
                    )}
                  </div>
                )}
                {isLoading && allMessages.length === 0 ? (
                  <div className="p-8 text-center text-[#e5e4e2]/60">
                    <RefreshCw className="mx-auto mb-2 h-8 w-8 animate-spin" />
                    Ładowanie wiadomości...
                  </div>
                ) : filteredMessages.length === 0 ? (
                  <div className="p-8 text-center">
                    <Inbox className="mx-auto mb-4 h-12 w-12 text-[#e5e4e2]/20" />
                    <p className="text-sm text-[#e5e4e2]/60">Brak wiadomości</p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#d3bb73]/10">
                    {messageThreads.map((thread) => {
                      if (!thread.replies.length) return renderMessageRow(thread.root);
                      const open = isThreadOpen(thread);
                      return (
                        <div key={`thread:${thread.key}`} className="divide-y divide-[#d3bb73]/[0.06]">
                          {renderMessageRow(thread.root, thread)}
                          {open &&
                            thread.replies.map((reply, index) => (
                              // Odpowiedzi wcięte pod wiadomością, z przerywaną linią wątku i kółkiem — jak w Thunderbirdzie.
                              <div key={reply.key} className="relative pl-6">
                                <span
                                  aria-hidden="true"
                                  className={`pointer-events-none absolute left-3 top-0 border-l border-dashed border-[#d3bb73]/40 ${
                                    index === thread.replies.length - 1 ? 'h-1/2' : 'bottom-0'
                                  }`}
                                />
                                <span
                                  aria-hidden="true"
                                  className="pointer-events-none absolute left-[9px] top-1/2 h-[7px] w-[7px] -translate-y-1/2 rounded-full border border-[#d3bb73]/70 bg-[#0f1119]"
                                />
                                {renderMessageRow(reply)}
                              </div>
                            ))}
                        </div>
                      );
                    })}

                    {messagesData?.hasMore && (
                      <div ref={observerTarget} className="flex items-center justify-center p-4">
                        <div className="flex items-center gap-2 text-[#d3bb73]">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span className="text-xs">Ładowanie kolejnych…</span>
                        </div>
                      </div>
                    )}

                    {!messagesData?.hasMore && filteredMessages.length > 0 && (
                      <div className="p-3 text-center text-[10px] text-[#e5e4e2]/35">
                        Koniec listy wiadomości
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div
              className={`${selectedMessage ? 'flex' : 'hidden lg:flex'} min-h-0 min-w-0 flex-1`}
            >
              <MessagePreviewPane
                message={selectedMessage}
                canManage={canManage}
                canSend={canSend && (selectedMessage?.type === 'contact_form' || sendingAccounts.some(account => account.id === selectedMessage?.email_account_id))}
                onClose={() => setSelectedMessageId(null)}
                onOpenInNewWindow={openMessageInNewWindow}
                onReply={handleReply}
                onForward={handleForward}
                onAssign={(message) => {
                  if (message.type === 'received' || message.type === 'contact_form') {
                    handleAssign(message.id, message.type, message.assigned_to || null);
                  }
                }}
                onCreateInquiry={handleCreateInquiry}
                onQuickInquiry={handleQuickInquiry}
                onCreateTask={canCreateTasks ? handleCreateTask : undefined}
                onDelete={(message) => handleDelete(message.id, message.type, Boolean(message.isDeleted))}
                canTrash={Boolean(selectedMessage && canTrashMessage(selectedMessage))}
                canSpam={Boolean(selectedMessage && canSpamMessage(selectedMessage))}
                onSpam={(message) => spam.requestSpam(message)}
                onNotSpam={(message) => { void spam.notSpam(message); }}
                restoringSpamId={spam.restoringId}
              />
            </div>
          </div>
        </div>
      </div>

      {showMobileSearch && (
        <MobileSearchModal
          setShowMobileSearch={setShowMobileSearch}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          handleAdvancedSearch={handleAdvancedSearch}
          handleClearSearch={handleClearSearch}
        />
      )}

      {showMobileFilters && (
        <MessageMobileFilteredModal
          setShowMobileFilters={setShowMobileFilters}
          selectedAccount={selectedAccount}
          setSelectedAccount={setSelectedAccount}
          emailAccounts={emailAccounts}
          filterType={filterType}
          setFilterType={(type: string) => setFilterType(type as MessageFolder)}
          hasContactFormAccess={hasContactFormAccess}
          canManage={canManage}
        />
      )}

      {spam.dialog}
      <SpamSendersModal
        accountId={spamSendersAccount}
        accountName={(() => {
          const account = emailAccounts.find((item) => item.id === spamSendersAccount);
          return account?.display_name || account?.email_address;
        })()}
        onClose={() => setSpamSendersAccount(null)}
        onChanged={() => {
          refetchDebounced();
          void refetchUnreadCounts();
        }}
      />

      <FullScreenLoader show={preparingForward} title="Przekazywanie wiadomości" description="Pobieram treść i załączniki wiadomości…" />

      <ComposeEmailModal
        isOpen={showNewMessageModal}
        onClose={() => {
          setShowNewMessageModal(false);
          setReplyToMessage(null);
          setForwardMessage(null);
          setForwardAttachments([]);
        }}
        onSend={handleSendNewMessage}
        initialTo={extractReplyAddress(replyToMessage)}
        initialSubject={
          replyToMessage
            ? replySubject(replyToMessage.subject)
            : forwardMessage
              ? forwardSubject(forwardMessage.subject)
              : ''
        }
        initialBody=""
        replyContext={
          replyToMessage || forwardMessage
            ? quoteContext(replyToMessage || forwardMessage)
            : undefined
        }
        quoteMode={forwardMessage && !replyToMessage ? 'forward' : 'reply'}
        initialAttachments={forwardMessage && !replyToMessage ? forwardAttachments : undefined}
        selectedAccountId={replyToMessage?.email_account_id || forwardMessage?.email_account_id || selectedAccount}
        emailAccounts={sendingAccounts}
      />

      {showAssignModal && messageToAssign && (
        <AssignMessageModal
          messageId={messageToAssign.id}
          messageType={messageToAssign.type}
          currentAssignee={messageToAssign.assignedTo}
          onClose={() => {
            setShowAssignModal(false);
            setMessageToAssign(null);
          }}
          onSuccess={() => {
            refetchDebounced();
          }}
        />
      )}

      {inquiryMessage && (
        <CreateInquiryFromMessageModal
          message={inquiryMessage}
          userId={userId}
          onClose={() => setInquiryMessage(null)}
          onSuccess={async () => {
            const source = inquiryMessage;
            if (!source) return;
            setInquiryMessage(null);
            await refreshMessageSales(source);
          }}
        />
      )}

      {taskMessage && (
        <CreateTaskFromMessageModal
          message={taskMessage}
          createdBy={currentEmployee?.id || userId}
          onClose={() => setTaskMessage(null)}
          onSuccess={() => setTaskMessage(null)}
        />
      )}
    </div>
  );
}
