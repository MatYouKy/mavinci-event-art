import EmployeeAvatar from '../components/EmployeeAvatar';
import { groupMailThreads, mailThreadRepliesLabel, mailThreadUnreadLabel, type MailThread } from '../lib/mailThreads';
import React, { useState, useCallback, useRef, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  TextInput,
  AppState,
} from 'react-native';
import BrandHeading from '../components/BrandHeading';
import { readMessageSalesContext, hasMessageInquiry, salesAiLabel, salesStageLabel, messageInquiryOwners } from '../lib/messageSalesContext';
import { Feather } from '@expo/vector-icons';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { colors, spacing, typography, borderRadius, ink } from '../theme';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import PermissionGate from '../components/PermissionGate';
import SwipeableRow, { type SwipeAction } from '../components/SwipeableRow';
import { NoticeScope, useNotice } from '../components/Inquiries/InquiryKit';
import { SpamSendersSheet, SpamSheet } from '../components/Mail/MailSafety';
import { SPAM_RETENTION_DAYS } from '../lib/mailSafety';
import { humanizeMessageEnums } from '../lib/messageLabels';
import MailboxDrawer, {
  MAIL_SCREEN_FOLDERS, MailboxIconMark, MailboxMark, mailboxesUnread, mailUnreadBadge, type MailScreenFolder,
} from '../components/Mail/MailboxDrawer';
import {
  canSpamMail, canTrashMail, fetchMailbox, listMail, loadMailInfo, mailboxes as mailboxList, markAllMailRead, markMailRead, saveMailboxOrder,
  searchMail, senderName, sendingAccounts, trashMail, unmarkMailSpam, type MailFolder, type MailInfo, type MailItem,
} from '../lib/mailApi';

/*
 * Poczta w telefonie — jak Wiadomości w CRM i na Macu (to samo API `/bridge/native/v1/messages`): skrzynki (własne i przypisane,
 * bez ukrytych w Ustawieniach) z liczbą nieprzeczytanych, foldery Odebrane, Wysłane, Wszystkie (rozmowy z odpowiedziami) i Kosz,
 * wyszukiwanie, wątki jak w Thunderbirdzie, przesunięcie wiersza (przeczytana / nieprzeczytana, kosz), „Pobierz pocztę”
 * i „Wszystkie przeczytane” w skrzynce, „Napisz” — nowa wiadomość. „Formularze WWW” — formularz kontaktowy i zgłoszenia ze strony.
 * Skrzynkę i folder wybiera się przyciskiem obok wyszukiwarki — panel z lewej ze skrzynkami i folderami (`MailboxDrawer`, jak
 * w Edison Mail); przycisk pokazuje wybraną skrzynkę i liczbę nieprzeczytanych w pozostałych, a nad listą jest nazwa folderu
 * i skrzynki. Poczta pobiera się z serwerów pocztowych automatycznie (synchronizacja na serwerze); lista odświeża się sama, gdy
 * przyjdzie nowa wiadomość (Realtime, jak w CRM) i po powrocie do aplikacji. „Pobierz pocztę” (sprawdź teraz) — ikona po prawej
 * stronie wyszukiwarki w wybranej skrzynce. Przesunięcie wiersza w lewo odsłania przyciski (przeczytana, kosz) — kosz działa
 * dopiero po naciśnięciu.
 */

/** Pierwsza strona listy po cichym odświeżeniu, a za nią wczytane wcześniej starsze wiadomości (przewinięcie zostaje). */
export function mergeFirstPage<T extends { type: string; id: string; date: string }>(current: T[], page: T[]): T[] {
  if (current.length <= page.length || !page.length) return page;
  const key = (item: T) => `${item.type}:${item.id}`;
  const known = new Set(page.map(key));
  const oldest = new Date(page[page.length - 1].date).getTime();
  const older = current.filter((item) => !known.has(key(item)) && new Date(item.date).getTime() < oldest);
  return [...page, ...older];
}

type Folder = MailScreenFolder;

const FOLDERS = MAIL_SCREEN_FOLDERS;

/** Wiadomość w wątku (`groupMailThreads`, jak lista Wiadomości w CRM). */
type ThreadedMail = MailItem & { key: string; isRead: boolean };

/** Wiersz listy: osobna wiadomość, wiadomość na górze wątku albo odpowiedź pod nią. */
type MailRow =
  | { id: string; kind: 'single'; mail: ThreadedMail }
  | { id: string; kind: 'root'; mail: ThreadedMail; thread: MailThread<ThreadedMail> }
  | { id: string; kind: 'reply'; mail: ThreadedMail; last: boolean };

interface WebhookSource {
  name: string;
  slug: string;
}

interface InboundEvent {
  kind: 'webhook';
  id: string;
  title: string;
  body: string | null;
  event_type: string;
  event_time: string | null;
  created_at: string;
  priority: 'low' | 'normal' | 'high' | 'critical';
  source: WebhookSource | WebhookSource[] | null;
}

interface ContactMessage {
  kind: 'contact';
  id: string;
  name: string;
  email: string;
  subject: string | null;
  message: string;
  category: string;
  source_page: string;
  status: string;
  priority: string;
  created_at: string;
}

type FormMessage = InboundEvent | ContactMessage;

function getSource(source: InboundEvent['source']): WebhookSource | null {
  if (Array.isArray(source)) return source[0] ?? null;
  return source;
}

const mailKey = (item: Pick<MailItem, 'type' | 'id'>) => `${item.type}:${item.id}`;

function MessagesContent() {
  const navigation = useNavigation<any>();
  const { employee } = useAuth();
  const notice = useNotice();
  const [folder, setFolder] = useState<Folder>('received');
  const [mailbox, setMailbox] = useState<string>('all');
  const [info, setInfo] = useState<MailInfo | null>(null);
  const [items, setItems] = useState<MailItem[]>([]);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [query, setQuery] = useState('');
  const [searchActive, setSearchActive] = useState<string | null>(null);
  // Spam: okno „Oznacz jako spam” (wiadomość) i lista zablokowanych nadawców skrzynki.
  const [spamTarget, setSpamTarget] = useState<MailItem | null>(null);
  const [spamSendersOpen, setSpamSendersOpen] = useState(false);
  const scope = `${employee?.id}:${folder}:${mailbox}:${searchActive ?? ''}`;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const [forms, setForms] = useState<FormMessage[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  // Kolejność skrzynek w trakcie zapisu — odczyt z serwera w tym czasie jej nie cofa.
  const pendingOrder = useRef<string[] | null>(null);

  const boxes = useMemo(() => mailboxList(info), [info]);
  const account = mailbox !== 'all' && boxes.some((box) => box.id === mailbox) ? mailbox : 'all';
  const canCompose = sendingAccounts(info).length > 0;

  /** `load` — wejście na ekran / zmiana folderu, `refresh` — pociągnięcie listy, `silent` — nowa poczta albo powrót do aplikacji. */
  const fetchMessages = useCallback(async (mode: 'load' | 'refresh' | 'silent' = 'load') => {
    if (!employee?.id) return;
    const requested = scopeRef.current;
    const silent = mode === 'silent';
    if (mode === 'refresh') setRefreshing(true);
    else if (!silent) setIsLoading(true);
    if (!silent) setErrorMessage(null);

    try {
      if (folder !== 'forms') {
        const mailInfo = await loadMailInfo();
        if (requested !== scopeRef.current) return;
        setInfo(pendingOrder.current ? { ...mailInfo, mailboxOrder: pendingOrder.current } : mailInfo);
        const visible = mailboxList(mailInfo);
        const target = mailbox !== 'all' && visible.some((box) => box.id === mailbox) ? mailbox : 'all';
        if (mailbox !== 'all' && target === 'all') setMailbox('all');
        if (!visible.length) {
          setItems([]);
          setHasMore(false);
          return;
        }
        const mailFolder: MailFolder = folder;
        if (searchActive) {
          const result = await searchMail(target, folder === 'trash' ? 'all' : mailFolder, searchActive);
          if (requested !== scopeRef.current) return;
          setItems(result.messages);
          setHasMore(false);
        } else {
          const result = await listMail(target, mailFolder, 0);
          if (requested !== scopeRef.current) return;
          if (silent && itemsRef.current.length > result.messages.length) {
            // Wczytane starsze strony zostają (bez przeskoku listy); „więcej” bez zmian.
            setItems((current) => mergeFirstPage(current, result.messages));
          } else {
            setItems(result.messages);
            setHasMore(result.hasMore);
          }
        }
      } else {
        const [contactResult, webhookResult] = await Promise.all([
          supabase
            .from('contact_messages')
            .select('id, name, email, subject, message, category, source_page, status, priority, created_at')
            .is('deleted_at', null)
            .order('created_at', { ascending: false })
            .limit(50),
          supabase
            .from('inbound_events')
            .select(`
              id,
              title,
              body,
              event_type,
              event_time,
              created_at,
              priority,
              source:webhook_sources(name, slug)
            `)
            .order('created_at', { ascending: false })
            .limit(50),
        ]);

        if (contactResult.error && webhookResult.error) {
          throw contactResult.error;
        }
        if (contactResult.error) console.error('Error fetching contact messages:', contactResult.error);
        if (webhookResult.error) console.error('Error fetching webhook messages:', webhookResult.error);

        const contactMessages = (contactResult.data || []).map((item) => ({ ...item, kind: 'contact' as const }));
        const webhookMessages = (webhookResult.data || []).map((item) => ({ ...item, kind: 'webhook' as const })) as InboundEvent[];

        setForms([...contactMessages, ...webhookMessages]
          .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
          .slice(0, 50));
      }
    } catch (err) {
      console.error('Error fetching inbox:', err);
      if (requested === scopeRef.current && !silent) {
        setErrorMessage(err instanceof Error && err.message ? err.message : 'Nie udało się pobrać wiadomości. Pociągnij w dół, aby spróbować ponownie.');
      }
    } finally {
      setIsLoading(false);
      setRefreshing(false);
    }
  }, [employee?.id, folder, mailbox, searchActive]);

  useFocusEffect(useCallback(() => {
    void fetchMessages();
  }, [fetchMessages]));

  // Nowa poczta na żywo (jak w CRM): zmiany w odebranych / wysłanych / formularzach → ciche odświeżenie (bez wyszukiwania),
  // a po powrocie aplikacji z tła — nadrobienie zmian.
  const liveRefresh = useRef(fetchMessages);
  liveRefresh.current = fetchMessages;
  const searching = useRef(searchActive);
  searching.current = searchActive;
  useFocusEffect(useCallback(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running = false;
    let pending = false;
    const run = async () => {
      if (running) { pending = true; return; }
      running = true;
      try {
        if (!searching.current) await liveRefresh.current('silent');
      } finally {
        running = false;
        if (pending) { pending = false; schedule(); }
      }
    };
    const schedule = () => { clearTimeout(timer); timer = setTimeout(() => void run(), 800); };
    // Unikalna nazwa — poprzedni kanał (po wyjściu z ekranu) może jeszcze się zamykać.
    const channel = supabase.channel(`mobile-mail-live-${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'received_emails' }, schedule)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sent_emails' }, schedule)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contact_messages' }, schedule)
      .subscribe();
    const appState = AppState.addEventListener('change', (state) => { if (state === 'active') schedule(); });
    return () => {
      clearTimeout(timer);
      appState.remove();
      void supabase.removeChannel(channel);
    };
  }, [employee?.id]));

  const loadMore = async () => {
    if (!hasMore || loadingMore || searchActive || folder === 'forms') return;
    const requested = scopeRef.current;
    setLoadingMore(true);
    try {
      const result = await listMail(account, folder, itemsRef.current.length);
      if (requested !== scopeRef.current) return;
      setItems((current) => {
        const known = new Set(current.map(mailKey));
        return [...current, ...result.messages.filter((item) => !known.has(mailKey(item)))];
      });
      setHasMore(result.hasMore);
    } catch {
      // Kolejna próba przy następnym przewinięciu.
    } finally {
      setLoadingMore(false);
    }
  };

  // Lejek sprzedaży i analiza AI na żywo (zmiany zapytań) — jak w CRM.
  useFocusEffect(useCallback(() => {
    let active = true, busy = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      if (!active || busy) return;
      busy = true;
      const requestedScope = scopeRef.current;
      try {
        const context = await readMessageSalesContext(supabase, itemsRef.current.map((item) => ({ type: item.type, id: item.id })));
        if (active && requestedScope === scopeRef.current) {
          setItems((current) => current.map((item) => ({ ...item, sales: context[mailKey(item)] || item.sales })));
        }
      } finally { busy = false; }
    };
    const schedule = () => { clearTimeout(timer); timer = setTimeout(() => void refresh(), 400); };
    const channel = supabase.channel('mobile-mail-sales')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks', filter: 'is_inquiry=eq.true' }, schedule)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'email_ai_qualifications' }, schedule)
      .subscribe();
    return () => { active = false; clearTimeout(timer); void supabase.removeChannel(channel); };
  }, [employee?.id]));

  // Wątki jak w CRM i Thunderbirdzie: wiadomość, która zaczęła rozmowę, a pod nią „N odpowiedzi”; po rozwinięciu odpowiedzi
  // wcięte pod spodem. Domyślnie zwinięte. Wyniki wyszukiwania — bez wątków.
  const [threadOpen, setThreadOpen] = useState<Record<string, boolean>>({});
  const mailRows = useMemo<MailRow[]>(() => {
    const threaded: ThreadedMail[] = items.map((item) => ({ ...item, key: mailKey(item), isRead: item.isRead !== false }));
    if (searchActive) return threaded.map((mail) => ({ id: mail.key, kind: 'single' as const, mail }));
    const threads = groupMailThreads<ThreadedMail>(threaded, boxes.map((box) => box.email_address));
    return threads.flatMap((thread): MailRow[] => {
      if (!thread.replies.length) return [{ id: thread.key, kind: 'single', mail: thread.root }];
      const rows: MailRow[] = [{ id: thread.key, kind: 'root', mail: thread.root, thread }];
      if (threadOpen[thread.key]) {
        thread.replies.forEach((reply, index) => rows.push({ id: reply.key, kind: 'reply', mail: reply, last: index === thread.replies.length - 1 }));
      }
      return rows;
    });
  }, [items, boxes, threadOpen, searchActive]);

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    const today = new Date();
    if (date.toDateString() === today.toDateString()) {
      return date.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
    }
    return date.toLocaleDateString('pl-PL', { day: '2-digit', month: 'short' });
  };

  const mailboxName = (id: string | undefined) => boxes.find((box) => box.id === id)?.account_name;

  const open = (item: MailItem) => {
    if (item.type === 'contact_form') navigation.navigate('ContactMessageDetail', { messageId: item.id });
    else if (item.type === 'received' || item.type === 'sent') navigation.navigate('EmailMessageDetail', { messageId: item.id, type: item.type });
  };

  const toggleRead = async (item: MailItem) => {
    const next = !item.isRead;
    setItems((current) => current.map((entry) => (mailKey(entry) === mailKey(item) ? { ...entry, isRead: next } : entry)));
    try {
      await markMailRead(item, next);
    } catch (cause) {
      setItems((current) => current.map((entry) => (mailKey(entry) === mailKey(item) ? { ...entry, isRead: !next } : entry)));
      notice.notify(cause instanceof Error ? cause.message : 'Nie udało się zmienić stanu wiadomości.', true);
    }
  };

  const moveToTrash = async (item: MailItem, restore: boolean) => {
    const done = await notice.run(
      restore ? 'Przywracanie…' : 'Przenoszenie do kosza…',
      async () => { await trashMail(item, restore); return true; },
      restore ? 'Przywrócono wiadomość' : 'Przeniesiono do kosza — przywrócisz ją w folderze Kosz',
    );
    if (done) setItems((current) => current.filter((entry) => mailKey(entry) !== mailKey(item)));
  };

  /** Po „Oznacz jako spam” / „To nie spam” wiadomość znika z folderu; inne od nadawcy — po odświeżeniu listy. */
  const dropMail = (item: MailItem) => setItems((current) => current.filter((entry) => mailKey(entry) !== mailKey(item)));

  const notSpam = async (item: MailItem) => {
    const result = await notice.run('Przywracanie ze Spamu…', () => unmarkMailSpam(item));
    if (result) {
      notice.notify(result.feedback || 'Wiadomość wróciła do Odebranych.');
      dropMail(item);
      void fetchMessages('silent');
    }
  };

  const fetchFromServer = async () => {
    if (account === 'all') return;
    const result = await notice.run('Pobieranie poczty…', () => fetchMailbox(account));
    if (result) {
      notice.notify(result.message || 'Pobrano pocztę');
      void fetchMessages('silent');
    }
  };

  const markAllRead = async () => {
    if (account === 'all') return;
    const result = await notice.run('Oznaczanie wszystkich jako odczytane…', () => markAllMailRead(account));
    if (result) {
      notice.notify(result.missing > 0
        ? `Oznaczono jako odczytane: ${result.marked}. Dla ${result.missing} wiadomości zmiana zapisana tylko w CRM.`
        : result.marked === 0 ? 'Wszystkie wiadomości w tej skrzynce są już odczytane.' : `Oznaczono wszystkie jako odczytane (${result.marked}).`);
      void fetchMessages('silent');
    }
  };

  const renderMail = ({ item: row }: { item: MailRow }) => {
    const item = row.mail;
    const unread = !item.isRead && item.type !== 'sent';
    const showMailbox = account === 'all' && boxes.length > 1;
    const owners = messageInquiryOwners(item.sales);
    const thread = row.kind === 'root' ? row.thread : null;
    const expanded = thread ? !!threadOpen[thread.key] : false;
    const person = item.type === 'sent' ? `Do: ${senderName(item.to)}` : senderName(item.from) || 'Nieznany nadawca';
    const subject = item.subjectLabel || item.subject;
    const icon: React.ComponentProps<typeof Feather>['name'] = item.type === 'sent' ? 'send' : item.type === 'contact_form' ? 'message-square' : 'mail';

    const actions: SwipeAction[] = [];
    if (item.type === 'received' && !item.isDeleted && folder !== 'trash') {
      actions.push({
        key: 'read', label: item.isRead ? 'Nieprzeczyt.' : 'Przeczytana', icon: item.isRead ? 'mail' : 'check',
        color: colors.background.tertiary, foreground: colors.primary.gold, onPress: () => void toggleRead(item),
      });
    }
    if (canSpamMail(info, item) && folder !== 'trash') {
      const inSpam = Boolean(item.spamAt);
      actions.push({
        key: 'spam', label: inSpam ? 'Nie spam' : 'Spam', icon: inSpam ? 'check-circle' : 'slash',
        color: inSpam ? colors.status.success : colors.status.warning,
        onPress: () => { if (inSpam) void notSpam(item); else setSpamTarget(item); },
      });
    }
    if (canTrashMail(info, item)) {
      const restore = folder === 'trash' || Boolean(item.isDeleted);
      actions.push({
        key: 'trash', label: restore ? 'Przywróć' : 'Kosz', icon: restore ? 'rotate-ccw' : 'trash-2',
        color: restore ? colors.status.success : colors.status.error, onPress: () => void moveToTrash(item, restore),
      });
    }

    const content = (
      <TouchableOpacity
        style={[styles.messageRow, row.kind === 'reply' && styles.replyRow, unread && styles.messageUnread]}
        activeOpacity={0.7}
        // Zwinięty wątek: najnowsza wiadomość wątku (u359, jak Thunderbird i CRM); rozwinięty — wiadomość z wiersza.
        onPress={() => open(thread && !expanded ? thread.latest : item)}
      >
        {unread && <View style={styles.unreadBar} />}
        {row.kind === 'reply' && (
          // Linia wątku i kółko przy odpowiedzi (ostatnia — linia do połowy), jak w CRM.
          <View style={styles.threadGutter} pointerEvents="none">
            <View style={[styles.threadLine, row.last && styles.threadLineLast]} />
            <View style={styles.threadDot} />
          </View>
        )}
        <View style={styles.messageAvatar}>
          <Feather name={icon} size={17} color={unread ? colors.primary.gold : colors.text.tertiary} />
        </View>
        <View style={styles.messageContent}>
          <View style={styles.messageHeader}>
            <View style={styles.senderLine}>
              <Text style={[styles.messageSender, unread ? styles.messageTextBold : styles.messageTextRead]} numberOfLines={1}>{person}</Text>
              {/* Oznaki oszustwa z nadawcy i tematu (`mailSafety.ts`) — szczegóły w wiadomości („Sprawdź wiadomość”). */}
              {item.safety ? (
                <Feather name={item.safety.level === 'dangerous' ? 'alert-octagon' : 'alert-triangle'} size={13}
                  color={item.safety.level === 'dangerous' ? colors.status.error : colors.status.warning}
                  accessibilityLabel={item.safety.title} />
              ) : null}
              {/* Opiekun zapytania z lejka przy nadawcy (jak w CRM); bez opiekuna — puste kółko. */}
              {hasMessageInquiry(item.sales) && (owners.length ? owners.map((owner) => (
                <View key={owner.id} accessibilityLabel={`Opiekun: ${owner.name}`}>
                  <EmployeeAvatar avatarUrl={owner.avatarUrl} avatarMetadata={owner.avatarMetadata} employeeName={owner.name} size={18} />
                </View>
              )) : <View style={styles.ownerEmpty} accessibilityLabel="Zapytanie bez opiekuna" />)}
            </View>
            {item.isStarred ? <Feather name="star" size={12} color={colors.primary.gold} /> : null}
            <Text style={[styles.messageDate, unread && styles.messageAccentUnread]}>{formatDate(item.date)}</Text>
          </View>
          <Text style={[styles.messageSubject, unread ? styles.messageAccentUnread : styles.messageTextRead]} numberOfLines={1}>
            {subject || '(brak tematu)'}
          </Text>
          {showMailbox && !!mailboxName(item.email_account_id) && (
            <Text style={styles.mailboxLabel} numberOfLines={1}>{mailboxName(item.email_account_id)}</Text>
          )}
          {hasMessageInquiry(item.sales) && (
            <View style={styles.chips}>
              {item.sales?.inquiries.map((inquiry) => <Text key={inquiry.id} style={styles.salesChip}>W lejku · {salesStageLabel(inquiry)}</Text>)}
              {!!salesAiLabel(item.sales?.aiStatus ?? null) && <Text style={styles.aiChip} numberOfLines={1}>{salesAiLabel(item.sales?.aiStatus ?? null)}</Text>}
            </View>
          )}
          {!!item.preview && <Text style={styles.messageSnippet} numberOfLines={2}>{item.preview}</Text>}
          {thread && (
            <TouchableOpacity
              style={styles.threadToggle}
              onPress={() => setThreadOpen((current) => ({ ...current, [thread.key]: !expanded }))}
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            >
              <Feather name="message-square" size={12} color={colors.text.secondary} />
              <Text style={styles.threadToggleText}>{mailThreadRepliesLabel(thread.replies.length)}</Text>
              {!expanded && thread.unreadReplies > 0 && (
                <Text style={styles.threadToggleUnread}>· {mailThreadUnreadLabel(thread.unreadReplies)}</Text>
              )}
              <Feather name={expanded ? 'chevron-up' : 'chevron-down'} size={13} color={colors.text.secondary} />
            </TouchableOpacity>
          )}
        </View>
        {unread ? <View style={styles.unreadDot} /> : <Feather name="chevron-right" size={16} color={colors.text.tertiary} />}
      </TouchableOpacity>
    );
    return actions.length ? (
      // Przesunięcie w prawo — przeczytana / nieprzeczytana (u363, jak w Mailu na iPhonie i w powiadomieniach); w lewo — wszystkie akcje.
      <SwipeableRow actions={actions} leadingActions={actions.filter((action) => action.key === 'read')} actionWidth={80}
        rowStyle={{ backgroundColor: colors.background.primary }}>{content}</SwipeableRow>
    ) : content;
  };

  const renderForm = ({ item }: { item: FormMessage }) => {
    const isContact = item.kind === 'contact';
    const source = isContact ? null : getSource(item.source);
    const eventDate = isContact ? item.created_at : item.event_time || item.created_at;
    const isUnread = isContact && item.status === 'new';

    return (
      <TouchableOpacity
        style={[styles.messageRow, isUnread && styles.messageUnread]}
        activeOpacity={0.7}
        onPress={() => navigation.navigate(
          isContact ? 'ContactMessageDetail' : 'InboundEventDetail',
          isContact ? { messageId: item.id } : { eventId: item.id },
        )}
      >
        {isUnread && <View style={styles.unreadBar} />}
        <View style={styles.messageAvatar}>
          <Feather name={isContact ? 'message-square' : 'file-text'} size={17} color={colors.primary.gold} />
        </View>
        <View style={styles.messageContent}>
          <View style={styles.messageHeader}>
            <Text style={styles.sourceName} numberOfLines={1}>
              {isContact ? 'mavinci.pl' : source?.name || source?.slug || 'Formularz WWW'}
            </Text>
            <Text style={[styles.messageDate, isUnread && styles.messageAccentUnread]}>{formatDate(eventDate)}</Text>
          </View>
          <Text style={[styles.messageSubject, isUnread && styles.messageAccentUnread]} numberOfLines={2}>
            {isContact
              ? item.subject
                ? humanizeMessageEnums(item.subject)
                : `Wiadomość od ${item.name}`
              : humanizeMessageEnums(item.title)}
          </Text>
          <Text style={styles.messageSnippet} numberOfLines={2}>
            {isContact ? item.message : item.body || 'Brak dodatkowej treści'}
          </Text>
        </View>
        {isUnread ? <View style={styles.unreadDot} /> : <Feather name="chevron-right" size={16} color={colors.text.tertiary} />}
      </TouchableOpacity>
    );
  };

  const allUnread = mailboxesUnread(info, boxes);
  const unreadTotal = account === 'all' ? allUnread : info?.unread.byAccount[account] || 0;
  // Nieprzeczytane w pozostałych skrzynkach — plakietka na przycisku skrzynek.
  const elsewhereUnread = account === 'all' ? 0 : Math.max(0, allUnread - unreadTotal);
  const folderEntry = FOLDERS.find((entry) => entry.id === folder) || FOLDERS[0];
  const placeBox = account === 'all' ? (boxes.length > 1 ? 'wszystkie skrzynki' : boxes[0]?.account_name || 'poczta') : mailboxName(account) || 'skrzynka';
  const currentPlace = folder === 'forms' ? 'Formularze WWW · formularz kontaktowy i zgłoszenia' : `${folderEntry.label} · ${placeBox}`;
  const mail = folder !== 'forms';
  const data = mail ? mailRows : forms;
  const searchable = mail && folder !== 'trash';
  // „Pobierz pocztę” (sprawdź teraz) — w wybranej skrzynce, w Odebranych i Wszystkich; poczta pobiera się też sama.
  const canFetch = Boolean(info?.canManage) && account !== 'all' && (folder === 'received' || folder === 'all');
  const canMarkAll = account !== 'all' && folder === 'received' && unreadTotal > 0 && !searchActive;

  const changeFolder = (next: Folder) => {
    if (next === folder) return;
    setFolder(next);
    setItems([]);
    setHasMore(false);
    if (next === 'forms' || next === 'trash') { setSearchActive(null); setQuery(''); }
  };

  const openDrawer = () => {
    setOrderError(null);
    setDrawerOpen(true);
    // Świeże liczniki nieprzeczytanych w panelu.
    void loadMailInfo()
      .then((fresh) => setInfo(pendingOrder.current ? { ...fresh, mailboxOrder: pendingOrder.current } : fresh))
      .catch(() => undefined);
  };

  const selectMailbox = (id: string) => {
    setDrawerOpen(false);
    if (folder === 'forms') changeFolder('received');
    if (id === account) return;
    setMailbox(id);
    setItems([]);
    setHasMore(false);
  };

  const selectFolder = (next: Folder) => {
    setDrawerOpen(false);
    changeFolder(next);
  };

  // Kolejność skrzynek — ta sama w CRM i na Macu (ukryte skrzynki zostają na swoich miejscach na końcu listy).
  const reorderMailboxes = async (ids: string[]) => {
    if (!info) return;
    const previous = info.mailboxOrder || [];
    const shown = new Set(ids);
    const order = [...ids, ...previous.filter((id) => !shown.has(id))];
    pendingOrder.current = order;
    setOrderError(null);
    setInfo((current) => (current ? { ...current, mailboxOrder: order } : current));
    try {
      await saveMailboxOrder(order);
    } catch (cause) {
      setInfo((current) => (current ? { ...current, mailboxOrder: previous } : current));
      setOrderError(cause instanceof Error && cause.message ? cause.message : 'Nie udało się zapisać kolejności skrzynek.');
    } finally {
      if (pendingOrder.current === order) pendingOrder.current = null;
    }
  };

  const openSettings = () => {
    setDrawerOpen(false);
    navigation.navigate('Settings');
  };

  const submitSearch = () => {
    const text = query.trim();
    if (text.length < 2) { notice.notify('Wpisz co najmniej 2 znaki.', true); return; }
    setSearchActive(text);
  };

  return (
    <NoticeScope value={notice.scope}>
    <View style={styles.container}>
      <View style={styles.searchRow}>
        <TouchableOpacity
          style={styles.boxButton}
          onPress={openDrawer}
          accessibilityRole="button"
          accessibilityLabel={`Skrzynki i foldery. Teraz: ${currentPlace}${elsewhereUnread ? `. Nieprzeczytane w innych skrzynkach: ${elsewhereUnread}` : ''}`}
          accessibilityHint="Otwiera panel ze skrzynkami i folderami"
        >
          {account === 'all' && boxes.length !== 1
            ? <MailboxIconMark icon="layers" size={28} active />
            : <MailboxMark name={(account === 'all' ? boxes[0]?.account_name : mailboxName(account)) || ''} size={28} active />}
          {elsewhereUnread > 0 ? <Text style={styles.boxButtonBadge}>{mailUnreadBadge(elsewhereUnread)}</Text> : null}
        </TouchableOpacity>
        {searchable ? (
          <View style={styles.searchBar}>
            <Feather name="search" size={16} color={colors.text.tertiary} />
            <TextInput value={query} onChangeText={setQuery} onSubmitEditing={submitSearch} returnKeyType="search" style={styles.searchInput}
              placeholder={account === 'all' ? 'Szukaj we wszystkich skrzynkach…' : `Szukaj w: ${mailboxName(account) || 'skrzynka'}…`}
              placeholderTextColor={ink(0.35)} autoCorrect={false} autoCapitalize="none" />
            {query || searchActive ? (
              <TouchableOpacity onPress={() => { setQuery(''); setSearchActive(null); }} accessibilityLabel="Wyczyść wyszukiwanie" style={styles.searchClear}>
                <Feather name="x-circle" size={16} color={colors.text.tertiary} />
              </TouchableOpacity>
            ) : null}
          </View>
        ) : (
          <TouchableOpacity style={styles.placePill} onPress={openDrawer} accessibilityRole="button" accessibilityLabel={`Skrzynki i foldery. Teraz: ${currentPlace}`}>
            <Feather name={folderEntry.icon} size={15} color={colors.text.tertiary} />
            <Text style={styles.placeText} numberOfLines={1}>{currentPlace}</Text>
            <Feather name="chevron-right" size={15} color={colors.text.tertiary} />
          </TouchableOpacity>
        )}
        {canFetch ? (
          <TouchableOpacity
            style={[styles.boxButton, notice.busy ? styles.disabled : null]}
            onPress={() => void fetchFromServer()}
            disabled={Boolean(notice.busy)}
            accessibilityRole="button"
            accessibilityLabel={`Pobierz pocztę teraz: ${mailboxName(account) || 'skrzynka'}`}
            accessibilityHint="Poczta pobiera się też sama; to sprawdza serwer pocztowy od razu"
          >
            <Feather name="download-cloud" size={19} color={colors.primary.gold} />
          </TouchableOpacity>
        ) : null}
      </View>

      {searchable ? (
        // Folder i skrzynka nad listą (wybór — panel po lewej) i „Wszystkie przeczytane” w wybranej skrzynce.
        <View style={styles.titleRow}>
          <TouchableOpacity style={styles.titleText} onPress={openDrawer} accessibilityRole="button" accessibilityLabel={`Skrzynki i foldery. Teraz: ${currentPlace}`}>
            <BrandHeading style={styles.folderTitle} numberOfLines={1}>{folderEntry.label}</BrandHeading>
            <Text style={styles.folderPlace} numberOfLines={1}>· {placeBox}</Text>
            {folder === 'received' && unreadTotal > 0 ? <Text style={styles.folderUnread}>{mailUnreadBadge(unreadTotal)}</Text> : null}
          </TouchableOpacity>
          {folder === 'spam' && account !== 'all' && info?.trashMailboxIds.includes(account) ? (
            <TouchableOpacity
              style={styles.titleAction}
              onPress={() => setSpamSendersOpen(true)}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={`Zablokowani nadawcy: ${mailboxName(account) || 'skrzynka'}`}
            >
              <Feather name="slash" size={14} color={colors.primary.gold} />
              <Text style={styles.titleActionText}>Zablokowani</Text>
            </TouchableOpacity>
          ) : null}
          {canMarkAll ? (
            <TouchableOpacity
              style={styles.titleAction}
              onPress={() => void markAllRead()}
              disabled={Boolean(notice.busy)}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={`Oznacz wszystkie jako przeczytane: ${mailboxName(account) || 'skrzynka'}`}
            >
              <Feather name="check-circle" size={14} color={colors.primary.gold} />
              <Text style={styles.titleActionText}>Wszystkie przeczytane</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {searchActive ? (
        <Text style={styles.searchInfo}>Wyniki wyszukiwania „{searchActive}”: {items.length}</Text>
      ) : null}

      {isLoading && !data.length ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary.gold} />
        </View>
      ) : (
        <FlatList
          data={data as any[]}
          key={mail ? 'mail' : 'forms'}
          keyExtractor={(item) => item.id}
          renderItem={mail ? (renderMail as any) : (renderForm as any)}
          onEndReachedThreshold={0.4}
          onEndReached={() => void loadMore()}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => fetchMessages('refresh')} tintColor={colors.primary.gold} />
          }
          contentContainerStyle={[styles.listContent, data.length === 0 && styles.emptyListContent]}
          ListHeaderComponent={errorMessage || (folder === 'spam' && !searchActive) ? (
            <>
              {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}
              {folder === 'spam' && !searchActive ? (
                <Text style={styles.spamInfo}>Wiadomości w Spamie są usuwane automatycznie po {SPAM_RETENTION_DAYS} dniach.</Text>
              ) : null}
            </>
          ) : null}
          ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.primary.gold} style={styles.more} /> : null}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Feather name={mail ? 'inbox' : 'file-text'} size={48} color={colors.text.tertiary} />
              <Text style={styles.emptyText}>
                {mail
                  ? boxes.length === 0
                    ? 'Brak skrzynek. Sprawdź Ustawienia → Skrzynki pocztowe.'
                    : searchActive ? 'Nie znaleziono wiadomości.'
                      : folder === 'trash' ? 'Kosz jest pusty' : folder === 'spam' ? 'Spam jest pusty'
                        : folder === 'sent' ? 'Brak wysłanych wiadomości' : 'Brak wiadomości e-mail'
                  : 'Brak wiadomości z formularzy'}
              </Text>
            </View>
          }
        />
      )}

      {mail && canCompose ? (
        <TouchableOpacity
          style={styles.fab}
          onPress={() => navigation.navigate('MailCompose', { mode: 'new', accountId: account !== 'all' ? account : undefined })}
          accessibilityRole="button"
          accessibilityLabel="Napisz wiadomość"
        >
          <Feather name="edit-3" size={20} color={colors.background.primary} />
          <Text style={styles.fabText}>Napisz</Text>
        </TouchableOpacity>
      ) : null}
      <MailboxDrawer
        visible={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        info={info}
        boxes={boxes}
        account={account}
        folder={folder}
        onSelectAccount={selectMailbox}
        onSelectFolder={selectFolder}
        onReorder={(ids) => void reorderMailboxes(ids)}
        orderError={orderError}
        onOpenSettings={openSettings}
      />
      <SpamSheet
        target={spamTarget}
        mailboxAddress={info?.accounts.find((box) => box.id === spamTarget?.email_account_id)?.email_address}
        notice={notice}
        onClose={() => setSpamTarget(null)}
        onDone={() => {
          if (spamTarget) dropMail(spamTarget);
          setSpamTarget(null);
          void fetchMessages('silent');
        }}
      />
      <SpamSendersSheet
        accountId={spamSendersOpen && account !== 'all' ? account : null}
        accountName={mailboxName(account)}
        notice={notice}
        onClose={() => setSpamSendersOpen(false)}
        onChanged={() => void fetchMessages('silent')}
      />
      {notice.overlay}
    </View>
    </NoticeScope>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background.primary },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  // Przycisk skrzynek i folderów (panel), wyszukiwarka i „Pobierz pocztę” po prawej.
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginHorizontal: spacing.md, marginTop: spacing.sm },
  disabled: { opacity: 0.5 },
  titleRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 34,
    marginHorizontal: spacing.md, marginTop: spacing.sm,
  },
  titleText: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 },
  folderTitle: { fontFamily: typography.fontFamilies.heading, fontSize: typography.fontSizes.md, color: colors.text.primary, flexShrink: 0 },
  folderPlace: { flexShrink: 1, fontSize: typography.fontSizes.sm, color: colors.text.secondary },
  folderUnread: {
    minWidth: 22, textAlign: 'center', overflow: 'hidden', fontSize: 11, fontWeight: typography.fontWeights.semibold,
    color: colors.background.primary, backgroundColor: colors.primary.gold, borderRadius: 9, paddingHorizontal: 6, paddingVertical: 1,
  },
  titleAction: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
  titleActionText: { fontSize: typography.fontSizes.xs, color: colors.primary.gold, fontWeight: typography.fontWeights.semibold },
  boxButton: {
    width: 44, height: 40, alignItems: 'center', justifyContent: 'center',
    borderRadius: borderRadius.md, backgroundColor: colors.background.tertiary,
  },
  boxButtonBadge: {
    position: 'absolute', top: -5, right: -6, minWidth: 18, height: 18, lineHeight: 18, paddingHorizontal: 4, borderRadius: 9, overflow: 'hidden',
    textAlign: 'center', fontSize: 10, fontWeight: typography.fontWeights.bold, color: colors.background.primary, backgroundColor: colors.primary.gold,
  },
  searchBar: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm,
    minHeight: 40, borderRadius: borderRadius.md, backgroundColor: colors.background.tertiary,
  },
  placePill: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm,
    minHeight: 40, borderRadius: borderRadius.md, backgroundColor: colors.background.tertiary,
  },
  placeText: { flex: 1, fontSize: typography.fontSizes.sm, color: colors.text.secondary },
  searchInput: { flex: 1, color: colors.text.primary, fontSize: typography.fontSizes.sm, paddingVertical: spacing.xs },
  searchClear: { padding: 4 },
  searchInfo: { fontSize: typography.fontSizes.xs, color: colors.text.tertiary, paddingHorizontal: spacing.md, paddingTop: spacing.sm },
  listContent: { paddingBottom: 96 },
  emptyListContent: { flexGrow: 1 },
  more: { marginVertical: spacing.md },
  messageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.default,
    backgroundColor: colors.background.primary,
    gap: 12,
  },
  // Nieprzeczytane jak w CRM: złote tło i pasek z lewej, złoty temat i data; przeczytane — przygaszone.
  messageUnread: { backgroundColor: colors.primary.gold + '12' },
  unreadBar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, backgroundColor: colors.primary.gold + '73' },
  messageAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.background.tertiary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  messageContent: { flex: 1 },
  messageHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3, gap: 6 },
  messageSender: { fontSize: typography.fontSizes.sm, color: colors.text.primary, flexShrink: 1 },
  senderLine: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, marginRight: spacing.xs, minWidth: 0 },
  ownerEmpty: { width: 16, height: 16, borderRadius: 8, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.primary.gold + '80' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4, marginTop: 4 },
  // Plakietki lejka w rozmiarze etykiet „Odebrane / Wysłane” w CRM.
  salesChip: {
    fontSize: 10, lineHeight: 13, color: colors.primary.gold, backgroundColor: colors.primary.gold + '26',
    paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, overflow: 'hidden',
  },
  aiChip: {
    fontSize: 10, lineHeight: 13, color: colors.text.secondary, backgroundColor: colors.background.tertiary,
    paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, overflow: 'hidden', flexShrink: 1,
  },
  threadToggle: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', marginTop: 6, paddingVertical: 2 },
  threadToggleText: { fontSize: typography.fontSizes.xs, color: colors.text.secondary },
  threadToggleUnread: { fontSize: typography.fontSizes.xs, color: colors.primary.gold, fontWeight: typography.fontWeights.semibold },
  // Odpowiedź w wątku: wcięcie z linią wątku (jak w CRM).
  replyRow: { paddingLeft: spacing.md + 22 },
  threadGutter: { position: 'absolute', left: spacing.md + 4, top: 0, bottom: 0, width: 12, alignItems: 'center' },
  threadLine: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: colors.primary.gold + '59' },
  threadLineLast: { bottom: '50%' },
  threadDot: {
    position: 'absolute', top: '50%', marginTop: -4, width: 8, height: 8, borderRadius: 4,
    borderWidth: 1, borderColor: colors.primary.gold + 'B3', backgroundColor: colors.background.primary,
  },
  sourceName: { fontSize: typography.fontSizes.xs, fontWeight: typography.fontWeights.semibold, color: colors.primary.gold, flex: 1, marginRight: spacing.sm },
  messageDate: { fontSize: typography.fontSizes.xs, color: colors.text.tertiary },
  messageSubject: { fontSize: typography.fontSizes.sm, color: colors.text.primary },
  messageSnippet: { fontSize: typography.fontSizes.xs, color: colors.text.tertiary, marginTop: 3, lineHeight: 17 },
  messageTextBold: { fontWeight: typography.fontWeights.bold },
  messageTextRead: { color: colors.text.secondary },
  messageAccentUnread: { color: colors.primary.gold, fontWeight: typography.fontWeights.semibold },
  unreadDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.primary.gold },
  mailboxLabel: { fontSize: typography.fontSizes.xs, color: colors.primary.gold, marginTop: 2 },
  emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 60, gap: 12 },
  emptyText: { fontSize: typography.fontSizes.sm, color: colors.text.tertiary },
  spamInfo: { marginHorizontal: spacing.md, marginTop: spacing.sm, fontSize: typography.fontSizes.xs, color: colors.text.tertiary },
  errorText: {
    margin: spacing.md,
    padding: spacing.md,
    color: colors.status.error,
    backgroundColor: colors.status.error + '12',
    borderRadius: borderRadius.md,
  },
  fab: {
    position: 'absolute', right: spacing.lg, bottom: spacing.lg, flexDirection: 'row', alignItems: 'center', gap: spacing.xs,
    paddingHorizontal: spacing.lg, height: 50, borderRadius: 25, backgroundColor: colors.primary.gold,
    shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 6,
  },
  fabText: { color: colors.background.primary, fontWeight: typography.fontWeights.semibold, fontSize: typography.fontSizes.md },
});

export default function MessagesScreen() {
  return (
    <PermissionGate module="messages">
      <MessagesContent />
    </PermissionGate>
  );
}
