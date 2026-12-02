import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { getBlobUtil } from '../lib/nativeBlobUtil';
import { decode } from 'base64-arraybuffer';
import { attachmentPreview, matchesPreviewBytes } from '../lib/attachmentPreview';
import { hasMessageInquiry, canClaimMessageInquiry, messageInquirySaveFeedback, salesAiLabel, salesStageLabel } from '../lib/messageSalesContext';
import { navigateToInquiry, openInCrmWeb } from '../navigation/navigationRef';
import { Feather } from '@expo/vector-icons';
import { RouteProp, useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { supabase } from '../lib/supabase';
import { colors, spacing, typography, borderRadius } from '../theme';
import { useAuth } from '../contexts/AuthContext';
import MailBody from '../components/Mail/MailBody';
import { AssignSheet, InquiryLinkSheet, MailMenu, TaskSheet, type MenuAction, type MenuDetail } from '../components/Mail/MailSheets';
import { MailSafetyCard, SpamBanner, SpamSheet, confirmMailLink } from '../components/Mail/MailSafety';
import { NoticeScope, useNotice } from '../components/Inquiries/InquiryKit';
import {
  canReplyMail, canSpamMail, canTrashMail, loadMailInfo, mailAttachments, mailDetail, mailSizeLabel, markMailRead, ownsMailbox, senderName,
  toggleMailStar, trashMail, unmarkMailSpam, type MailAttachment, type MailDetail, type MailInfo,
} from '../lib/mailApi';
import { mailAddresses } from '../lib/mailThreads';

/*
 * Wiadomość e-mail (odebrana albo wysłana) — najpierw „kto i co”: temat, nadawca (wysłana — adresat) z godziną, a zaraz pod nim
 * treść HTML (`MailBody`). Szczegóły (pełny adres, Do, DW, skrzynka, pełna data) — po rozwinięciu strzałką przy nadawcy.
 * Załączniki pod treścią (podgląd i pobranie; odebrane pobierane z serwera pocztowego przy pierwszym otwarciu). Na dole:
 * Odpowiedz, Odpowiedz wszystkim, Przekaż i „Więcej” — tam też przypisanie i zapytanie z lejka (informacja, „Dodaj do zapytań
 * i przypisz mnie”, „Otwórz zapytanie”), przeczytana / nieprzeczytana, gwiazdka, przypisanie pracownika, zadanie, powiązanie
 * z zapytaniem, kopiowanie adresu, CRM w przeglądarce, Spam (oznaczenie z blokadą nadawcy, „To nie spam”), „Sprawdź wiadomość”
 * (ocena bezpieczeństwa: podszywanie się, linki, załączniki — przy podejrzanej widoczna od razu, a linki otwierają się po
 * potwierdzeniu), kosz (także na serwerze pocztowym). Otwarcie oznacza wiadomość jako przeczytaną tylko we własnej lub
 * przypisanej skrzynce (jak w CRM).
 */

type EmailDetailRoute = RouteProp<RootStackParamList, 'EmailMessageDetail'>;

const fullDate = (value: string | null | undefined) => {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('pl-PL', { day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

/** Data przy nadawcy: dziś — godzina, wcześniej — dzień i miesiąc z godziną. */
const shortDate = (value: string | null | undefined) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const time = date.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === new Date().toDateString()) return time;
  return `${date.toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' })}, ${time}`;
};

/** Inicjały osoby do znaczka: „Mariusz Jegliński” → „MJ”, „biuro@firma.pl” → „B”. */
const personInitials = (value: string) => {
  const words = (value || '').split('@')[0].split(/[\s\-_.,"]+/).filter(Boolean);
  return words.slice(0, 2).map((word) => word.charAt(0)).join('').toLocaleUpperCase('pl-PL') || '@';
};

export default function EmailMessageDetailScreen() {
  const route = useRoute<EmailDetailRoute>();
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { employee } = useAuth();
  const notice = useNotice();
  const messageId = route.params.messageId;
  const type = route.params.type ?? 'received';

  const [info, setInfo] = useState<MailInfo | null>(null);
  const [message, setMessage] = useState<MailDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<MailAttachment[]>([]);
  const [attachmentsLoading, setAttachmentsLoading] = useState(false);
  const [attachmentsProblem, setAttachmentsProblem] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  // Szczegóły nagłówka (Do, DW, skrzynka, pełna data) — po rozwinięciu.
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [sheet, setSheet] = useState<null | 'assign' | 'task' | 'link'>(null);
  // „Sprawdź wiadomość” (szczegóły oceny bezpieczeństwa) i okno „Oznacz jako spam”.
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [spamOpen, setSpamOpen] = useState(false);
  const [addingInquiry, setAddingInquiry] = useState(false);
  const inquiryLock = useRef(false);
  const attachmentBusy = useRef(false);
  const [openingAttachment, setOpeningAttachment] = useState<string | null>(null);
  const attachmentGeneration = useRef(0);
  const previewFiles = useRef(new Set<string>());
  const loadedOnce = useRef(false);

  useEffect(() => () => {
    attachmentGeneration.current++;
    const blobUtil = getBlobUtil();
    if (blobUtil) for (const path of previewFiles.current) void blobUtil.fs.unlink(path).catch(() => undefined);
    previewFiles.current.clear();
  }, [messageId]);

  useLayoutEffect(() => {
    navigation.setOptions({ title: (type === 'sent' ? 'Wiadomość wysłana' : 'Wiadomość e-mail').toLocaleUpperCase('pl-PL') });
  }, [navigation, type]);

  const loadAttachments = useCallback(async (detail: MailDetail) => {
    if (detail.type !== 'received' && detail.type !== 'sent') return;
    setAttachmentsLoading(true);
    setAttachmentsProblem(null);
    const result = await mailAttachments(detail);
    setAttachments(result.files);
    setAttachmentsProblem(result.problem);
    setAttachmentsLoading(false);
  }, []);

  const fetchMessage = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError(null);
    try {
      const [mailInfo, detail] = await Promise.all([loadMailInfo(), mailDetail(messageId, type)]);
      setInfo(mailInfo);
      setMessage(detail);
      setAttachments(detail.attachments || []);
      if (!quiet) void loadAttachments(detail);
      // Jak w CRM: status „przeczytana” zmienia tylko właściciel lub osoba przypisana do skrzynki,
      // nie administrator otwierający cudzą wiadomość.
      if (!quiet && detail.type === 'received' && !detail.isRead && !detail.isDeleted && ownsMailbox(mailInfo, detail.email_account_id)) {
        markMailRead(detail, true)
          .then(() => setMessage((current) => (current ? { ...current, isRead: true } : current)))
          .catch(() => undefined);
      }
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : '';
      // Starszy odnośnik do formularza kontaktowego — ekran formularza.
      if (type === 'received' && /nie znaleziono/i.test(text)) {
        const { data: contact } = await supabase.from('contact_messages').select('id').eq('id', messageId).maybeSingle();
        if (contact) {
          navigation.replace('ContactMessageDetail', { messageId: contact.id });
          return;
        }
      }
      setError(text || 'Nie udało się otworzyć tej wiadomości.');
    } finally {
      setLoading(false);
    }
  }, [loadAttachments, messageId, navigation, type]);

  useEffect(() => { void fetchMessage(); }, [fetchMessage]);

  // Po powrocie z okna wysyłki lub zapytania — świeże dane (przypisanie, lejek), bez ponownego oznaczania.
  useFocusEffect(useCallback(() => {
    if (!loadedOnce.current) { loadedOnce.current = true; return; }
    void fetchMessage(true);
  }, [fetchMessage]));

  const openAttachment = async (attachment: MailAttachment, downloadOnly = false) => {
    if (attachmentBusy.current) return;
    attachmentBusy.current = true; setOpeningAttachment(attachment.id);
    const generation = attachmentGeneration.current;
    let path: string | null = null;
    let headerPath: string | null = null;
    // W Expo Go nie ma modułu natywnego — wtedy otwieramy podpisany link jak przy pobieraniu.
    const ReactNativeBlobUtil = getBlobUtil();
    try {
      const format = attachmentPreview(attachment.filename, attachment.content_type);
      if (downloadOnly || !format || Platform.OS === 'web' || !ReactNativeBlobUtil) {
        const { data, error: signError } = await supabase.storage.from('email-attachments')
          .createSignedUrl(attachment.storage_path, 300, { download: attachment.filename });
        if (signError || !data?.signedUrl) throw new Error('Nie udało się pobrać załącznika.');
        await Linking.openURL(data.signedUrl);
        return;
      }
      const { data, error: signError } = await supabase.storage.from('email-attachments').createSignedUrl(attachment.storage_path, 300);
      if (signError || !data?.signedUrl) throw new Error('Nie udało się odczytać załącznika.');
      // Private temporary copy; never send email documents to a public viewer.
      path = `${ReactNativeBlobUtil.fs.dirs.CacheDir}/mail-preview-${Date.now()}-${Math.random().toString(36).slice(2)}.${format.extension}`;
      headerPath = path + '.header';
      previewFiles.current.add(path); previewFiles.current.add(headerPath);
      const result = await ReactNativeBlobUtil.config({ path, timeout: 60000 }).fetch('GET', data.signedUrl);
      if (result.info().status !== 200) throw new Error('Nie udało się pobrać załącznika.');
      await ReactNativeBlobUtil.fs.slice(path, headerPath, 0, 16);
      const head = new Uint8Array(decode(await ReactNativeBlobUtil.fs.readFile(headerPath, 'base64')));
      if (generation !== attachmentGeneration.current) return;
      if (!matchesPreviewBytes(head, format.mime)) throw new Error('Ten plik nie obsługuje szybkiego podglądu. Użyj przycisku pobierania.');
      if (Platform.OS === 'ios') await ReactNativeBlobUtil.ios.openDocument(path);
      else await ReactNativeBlobUtil.android.actionViewIntent(path, format.mime, 'Podgląd załącznika');
    } catch (cause) {
      if (generation === attachmentGeneration.current) {
        notice.notify(cause instanceof Error ? cause.message : 'Nie udało się otworzyć podglądu. Użyj przycisku pobierania.', true);
      }
    } finally {
      if (headerPath && ReactNativeBlobUtil) { void ReactNativeBlobUtil.fs.unlink(headerPath).catch(() => undefined); previewFiles.current.delete(headerPath); }
      if (path && ReactNativeBlobUtil && generation !== attachmentGeneration.current) void ReactNativeBlobUtil.fs.unlink(path).catch(() => undefined);
      attachmentBusy.current = false;
      if (generation === attachmentGeneration.current) setOpeningAttachment(null);
    }
  };

  const addInquiry = async () => {
    if (!message || !employee?.id || inquiryLock.current) return;
    inquiryLock.current = true; setAddingInquiry(true);
    try {
      const { data, error: rpcError } = await supabase.rpc('crm_create_inquiry_from_message', {
        p_type: message.type, p_id: message.id, p_owner: employee.id,
      });
      if (rpcError) throw rpcError;
      if (!data?.id) throw new Error('Serwer nie potwierdził zapisu.');
      if (data.ownerId !== employee.id) Alert.alert('Przypisanie zapytania', messageInquirySaveFeedback(data, employee.id));
      await fetchMessage(true);
      navigateToInquiry(data.id);
    } catch (cause) {
      notice.notify((cause as { message?: string })?.message || 'Nie udało się zapisać zapytania.', true);
    } finally {
      inquiryLock.current = false; setAddingInquiry(false);
    }
  };

  const compose = (mode: 'reply' | 'replyAll' | 'forward') => {
    if (!message) return;
    navigation.navigate('MailCompose', { mode, messageId: message.id, type: message.type, accountId: message.email_account_id });
  };

  const changeRead = async (isRead: boolean) => {
    if (!message) return;
    const result = await notice.run(isRead ? 'Oznaczanie jako przeczytaną…' : 'Oznaczanie jako nieprzeczytaną…', () => markMailRead(message, isRead));
    if (result) {
      setMessage((current) => (current ? { ...current, isRead } : current));
      if (!isRead) navigation.goBack();
    }
  };

  const changeStar = async () => {
    if (!message) return;
    const result = await notice.run('Zapisywanie…', () => toggleMailStar(message));
    if (result) setMessage((current) => (current ? { ...current, isStarred: !current.isStarred } : current));
  };

  const changeTrash = () => {
    if (!message) return;
    const restore = Boolean(message.isDeleted);
    Alert.alert(restore ? 'Przywróć wiadomość' : 'Przenieś do kosza',
      message.type === 'received' || message.type === 'sent'
        ? 'Zmiana będzie widoczna także na serwerze pocztowym i w Thunderbirdzie.' : 'Wiadomość trafi do kosza CRM.', [
        { text: 'Anuluj', style: 'cancel' },
        {
          text: restore ? 'Przywróć' : 'Przenieś do kosza',
          style: restore ? 'default' : 'destructive',
          onPress: async () => {
            const result = await notice.run('Synchronizowanie z serwerem pocztowym…', async () => { await trashMail(message, restore); return true; });
            if (result) navigation.goBack();
          },
        },
      ]);
  };

  const notSpam = async () => {
    if (!message) return;
    const result = await notice.run('Przywracanie ze Spamu…', () => unmarkMailSpam(message));
    if (result) {
      notice.notify(result.feedback || 'Wiadomość wróciła do Odebranych.');
      void fetchMessage(true);
    }
  };

  const copyAddress = async () => {
    if (!message) return;
    const addresses = mailAddresses(message.type === 'sent' ? message.to : message.from);
    await Clipboard.setStringAsync(addresses.join(', '));
    notice.notify(addresses.length > 1 ? 'Skopiowano adresy e-mail' : 'Skopiowano adres e-mail');
  };

  if (loading) {
    return <View style={styles.centered}><ActivityIndicator size="large" color={colors.primary.gold} /></View>;
  }

  if (!message || error) {
    return (
      <View style={styles.centered}>
        <Feather name="alert-circle" size={42} color={colors.status.error} />
        <Text style={styles.errorText}>{error || 'Nie znaleziono wiadomości.'}</Text>
        <TouchableOpacity style={styles.retryButton} onPress={() => void fetchMessage()}>
          <Text style={styles.retryButtonText}>Spróbuj ponownie</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const deleted = Boolean(message.isDeleted);
  const canReply = canReplyMail(info, message);
  const canTrash = canTrashMail(info, message);
  const canSpam = canSpamMail(info, message);
  const inSpam = Boolean(message.spamAt);
  const safety = message.type === 'received' ? message.safetyReport : undefined;
  // Linki z wiadomości podejrzanej albo ze Spamu — po potwierdzeniu z prawdziwym adresem.
  const guardLinks = inSpam || Boolean(safety && safety.level !== 'safe');
  const sales = message.sales;
  const linked = hasMessageInquiry(sales);
  const mailboxName = info?.accounts.find((account) => account.id === message.email_account_id)?.account_name;
  const recipients = mailAddresses(message.to).length + mailAddresses(message.cc).length;
  const assigned = message.assigned_employee ? `${message.assigned_employee.name} ${message.assigned_employee.surname}`.trim() : '';

  // „Więcej”: najpierw przypisanie i zapytanie z lejka (informacja i czynności), potem pozostałe czynności.
  const details: MenuDetail[] = [];
  sales?.inquiries.forEach((inquiry) => {
    details.push({
      key: `inquiry-${inquiry.id}`, icon: 'trending-up',
      text: `W lejku${inquiry.archived ? ' (archiwum)' : ''} · ${salesStageLabel(inquiry)} · ${inquiry.ownerName ? `opiekun: ${inquiry.ownerName}` : 'bez opiekuna'}`,
    });
  });
  if (linked && sales?.aiStatus && salesAiLabel(sales.aiStatus)) details.push({ key: 'ai', icon: 'cpu', text: salesAiLabel(sales.aiStatus) || '' });
  if (assigned) details.push({ key: 'assigned', icon: 'user-check', text: `Przypisano: ${assigned}` });
  else if (message.type === 'received' && !linked) details.push({ key: 'assigned', icon: 'user', text: 'Nikt nie jest przypisany do tej wiadomości.' });

  const menu: MenuAction[] = [];
  if (!deleted && !inSpam && message.type === 'received' && (!sales?.inquiries.length || canClaimMessageInquiry(sales))) {
    menu.push({
      key: 'inquiry-add', icon: 'inbox',
      label: canClaimMessageInquiry(sales) ? 'Przypisz mnie do zapytania' : 'Dodaj do zapytań i przypisz mnie',
      onPress: () => void addInquiry(),
    });
  }
  sales?.inquiries.forEach((inquiry, index) => {
    menu.push({
      key: `inquiry-open-${inquiry.id}`, icon: 'external-link',
      label: (sales?.inquiries.length || 0) > 1 ? `Otwórz zapytanie ${index + 1}` : 'Otwórz zapytanie',
      onPress: () => navigateToInquiry(inquiry.id),
    });
  });
  if (info?.canManage && message.type !== 'sent' && !deleted) {
    // Wiadomość w lejku przypisuje się w zapytaniu (jak w CRM i na Macu).
    menu.push(linked && sales?.inquiries[0]
      ? { key: 'assign', label: 'Przypisz pracownika — w zapytaniu', icon: 'user-plus', onPress: () => navigateToInquiry(sales.inquiries[0].id) }
      : { key: 'assign', label: assigned ? 'Zmień przypisanie' : 'Przypisz pracownika', icon: 'user-plus', onPress: () => setSheet('assign') });
  }
  if (message.type === 'received' && !deleted) {
    menu.push(message.isRead
      ? { key: 'unread', label: 'Oznacz jako nieprzeczytaną', icon: 'mail', onPress: () => void changeRead(false) }
      : { key: 'read', label: 'Oznacz jako przeczytaną', icon: 'check', onPress: () => void changeRead(true) });
    menu.push({ key: 'star', label: message.isStarred ? 'Usuń gwiazdkę' : 'Oznacz gwiazdką', icon: 'star', onPress: () => void changeStar() });
  }
  if (info?.canCreateTasks && message.type !== 'sent' && !deleted) {
    menu.push({ key: 'task', label: 'Utwórz zadanie', icon: 'check-square', onPress: () => setSheet('task') });
  }
  if (!deleted && (message.type === 'received' || message.type === 'sent')) {
    menu.push({ key: 'link', label: 'Powiąż z zapytaniem', icon: 'link', onPress: () => setSheet('link') });
  }
  menu.push({ key: 'copy', label: message.type === 'sent' && recipients > 1 ? 'Kopiuj adresy e-mail' : 'Kopiuj adres e-mail', icon: 'copy', onPress: () => void copyAddress() });
  menu.push({ key: 'crm', label: 'Otwórz w CRM', icon: 'external-link', onPress: () => openInCrmWeb(`/crm/messages/${message.id}?type=${message.type}`) });
  if (safety) {
    menu.push({ key: 'safety', label: safetyOpen ? 'Ukryj ocenę bezpieczeństwa' : 'Sprawdź wiadomość', icon: 'shield', onPress: () => setSafetyOpen((current) => !current) });
  }
  if (canSpam) {
    menu.push(inSpam
      ? { key: 'not-spam', label: 'To nie spam', icon: 'check-circle', onPress: () => void notSpam() }
      : { key: 'spam', label: 'Oznacz jako spam', icon: 'slash', danger: true, onPress: () => setSpamOpen(true) });
  }
  if (canTrash) {
    menu.push({ key: 'trash', label: deleted ? 'Przywróć z kosza' : 'Przenieś do kosza', icon: deleted ? 'rotate-ccw' : 'trash-2', danger: !deleted, onPress: changeTrash });
  }

  const meta = (icon: React.ComponentProps<typeof Feather>['name'], label: string, value: string) => (
    value ? (
      <View style={styles.metaRow}>
        <Feather name={icon} size={15} color={colors.text.tertiary} />
        <View style={styles.metaContent}>
          <Text style={styles.metaLabel}>{label}</Text>
          <Text style={styles.metaValue} selectable>{value}</Text>
        </View>
      </View>
    ) : null
  );

  // „Kto”: odebrana — nadawca, wysłana — adresaci.
  const sent = message.type === 'sent';
  const personRaw = sent ? message.to : message.from;
  const person = sent ? `Do: ${senderName(personRaw) || personRaw || '—'}` : senderName(personRaw) || personRaw || 'Nieznany nadawca';
  const personAddress = mailAddresses(personRaw)[0] || '';
  const showAddress = Boolean(personAddress) && !sent && personAddress !== (senderName(personRaw) || '').toLowerCase();

  return (
    <NoticeScope value={notice.scope}>
      <View style={styles.container}>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.subjectRow}>
            <Text style={styles.subject} selectable>{message.subjectLabel || message.subject || '(brak tematu)'}</Text>
            {message.type === 'received' && !deleted ? (
              <TouchableOpacity onPress={() => void changeStar()} style={styles.star} accessibilityRole="button"
                accessibilityLabel={message.isStarred ? 'Usuń gwiazdkę' : 'Oznacz gwiazdką'}>
                <Feather name="star" size={20} color={message.isStarred ? colors.primary.gold : colors.text.tertiary} />
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Nadawca i godzina; strzałka rozwija szczegóły (Do, DW, skrzynka, pełna data). */}
          <TouchableOpacity
            style={styles.sender}
            onPress={() => setDetailsOpen((current) => !current)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityState={{ expanded: detailsOpen }}
            accessibilityLabel={`${person}, ${fullDate(message.date)}. ${detailsOpen ? 'Zwiń szczegóły' : 'Pokaż szczegóły'}`}
          >
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{personInitials(senderName(personRaw) || personRaw)}</Text>
            </View>
            <View style={styles.senderText}>
              <View style={styles.senderLine}>
                <Text style={styles.senderName} numberOfLines={1}>{person}</Text>
                {linked ? <Text style={styles.funnelChip}>W lejku</Text> : null}
              </View>
              {showAddress ? <Text style={styles.senderAddress} numberOfLines={1}>{personAddress}</Text> : null}
            </View>
            <Text style={styles.senderDate}>{shortDate(message.date)}</Text>
            <Feather name={detailsOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.text.tertiary} />
          </TouchableOpacity>

          {detailsOpen ? (
            <View style={styles.metaCard}>
              {meta('user', sent ? 'Wysłał(a)' : 'Od', message.from)}
              {meta('corner-down-right', 'Do', message.to)}
              {meta('users', 'DW', message.cc || '')}
              {meta('inbox', 'Skrzynka', mailboxName || '')}
              {meta('clock', sent ? 'Wysłano' : 'Otrzymano', fullDate(message.date))}
            </View>
          ) : null}
          {deleted ? <Text style={styles.deleted}>Wiadomość jest w koszu.</Text> : null}
          {inSpam && message.spamAt ? (
            <SpamBanner spamAt={message.spamAt} reason={message.spamReason} onNotSpam={canSpam ? () => void notSpam() : undefined} />
          ) : null}
          {safety ? (
            <MailSafetyCard report={safety} open={safetyOpen} onToggle={() => setSafetyOpen((current) => !current)}
              onSpam={canSpam && !inSpam ? () => setSpamOpen(true) : undefined} />
          ) : null}

          <MailBody html={message.html} text={message.body || message.preview || ''} onOpenLink={guardLinks ? confirmMailLink : undefined} />

          {attachments.length > 0 || attachmentsLoading || attachmentsProblem ? (
            <View style={styles.metaCard}>
              <View style={styles.attachmentsHead}>
                <Feather name="paperclip" size={14} color={colors.text.tertiary} />
                <Text style={[styles.metaLabel, styles.flex]}>Załączniki{attachments.length ? ` (${attachments.length})` : ''}</Text>
                {attachmentsLoading ? <ActivityIndicator size="small" color={colors.primary.gold} /> : null}
              </View>
              {attachmentsProblem ? (
                <View style={styles.attachmentsHead}>
                  <Text style={[styles.problemText, styles.flex]}>{attachmentsProblem}</Text>
                  <TouchableOpacity onPress={() => void loadAttachments(message)} accessibilityRole="button"><Text style={styles.link}>Ponów</Text></TouchableOpacity>
                </View>
              ) : null}
              {attachments.map((attachment) => (
                <View key={attachment.id} style={styles.attachmentRow}>
                  <TouchableOpacity style={[styles.attachmentRow, styles.flex]} disabled={Boolean(openingAttachment)} onPress={() => void openAttachment(attachment)}
                    accessibilityRole="button" accessibilityLabel={`${attachmentPreview(attachment.filename, attachment.content_type) ? 'Podgląd' : 'Pobierz'} załącznika ${attachment.filename}`}>
                    {openingAttachment === attachment.id ? <ActivityIndicator size="small" color={colors.primary.gold} /> : <Feather name="file" size={15} color={colors.primary.gold} />}
                    <Text style={styles.attachmentName} numberOfLines={1}>{attachment.filename}</Text>
                    {attachment.size_bytes ? <Text style={styles.muted}>{mailSizeLabel(attachment.size_bytes)}</Text> : null}
                  </TouchableOpacity>
                  <TouchableOpacity disabled={Boolean(openingAttachment)} onPress={() => void openAttachment(attachment, true)}
                    style={styles.iconButton} accessibilityRole="button" accessibilityLabel={`Pobierz załącznik ${attachment.filename}`}>
                    <Feather name="download" size={18} color={colors.primary.gold} />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          ) : null}
        </ScrollView>

        <View style={[styles.actions, { paddingBottom: insets.bottom + spacing.xs }]}>
          <ActionButton icon="corner-up-left" label="Odpowiedz" disabled={!canReply || deleted} onPress={() => compose('reply')} />
          {message.type !== 'contact_form' ? (
            <ActionButton icon="corner-up-left" double label="Wszystkim" disabled={!canReply || deleted || recipients < 2} onPress={() => compose('replyAll')} />
          ) : null}
          {message.type === 'received' || message.type === 'sent' ? (
            <ActionButton icon="corner-up-right" label="Przekaż" disabled={!canReply} onPress={() => compose('forward')} />
          ) : null}
          <ActionButton icon="more-horizontal" label={addingInquiry ? 'Zapisywanie…' : 'Więcej'} disabled={addingInquiry} onPress={() => setMenuOpen(true)} />
        </View>

        <MailMenu visible={menuOpen} title={message.subject || '(bez tematu)'} details={details} actions={menu} onClose={() => setMenuOpen(false)} />
        <AssignSheet message={sheet === 'assign' ? message : null} notice={notice} onClose={() => setSheet(null)}
          onSaved={() => { setSheet(null); void fetchMessage(true); }} />
        <TaskSheet message={sheet === 'task' ? message : null} notice={notice} onClose={() => setSheet(null)} onCreated={() => setSheet(null)} />
        <InquiryLinkSheet message={sheet === 'link' ? message : null} notice={notice} onClose={() => setSheet(null)}
          onLinked={() => { setSheet(null); void fetchMessage(true); }} />
        <SpamSheet target={spamOpen ? message : null} notice={notice}
          mailboxAddress={info?.accounts.find((account) => account.id === message.email_account_id)?.email_address}
          onClose={() => setSpamOpen(false)} onDone={() => { setSpamOpen(false); void fetchMessage(true); }} />
        {notice.overlay}
      </View>
    </NoticeScope>
  );
}

function ActionButton({ icon, label, onPress, disabled = false, double = false }: {
  icon: React.ComponentProps<typeof Feather>['name']; label: string; onPress: () => void; disabled?: boolean; double?: boolean;
}) {
  return (
    <TouchableOpacity style={[styles.action, disabled && styles.actionDisabled]} onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}>
      <View style={styles.actionIcon}>
        <Feather name={icon} size={20} color={colors.primary.gold} />
        {double ? <Feather name={icon} size={20} color={colors.primary.gold} style={styles.actionIconSecond} /> : null}
      </View>
      <Text style={styles.actionText} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background.primary },
  content: { padding: spacing.md, paddingBottom: spacing.xxl, gap: spacing.md },
  flex: { flex: 1 },
  centered: {
    flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl, backgroundColor: colors.background.primary,
  },
  subjectRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  subject: { flex: 1, fontSize: typography.fontSizes.lg, fontWeight: typography.fontWeights.bold, lineHeight: 24, color: colors.text.primary },
  // Nadawca: znaczek z inicjałami, imię i nazwisko (adres pod spodem), godzina i strzałka szczegółów.
  sender: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: -spacing.xs },
  avatar: {
    width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.primary.gold + '1F', borderWidth: 1, borderColor: colors.primary.gold + '59',
  },
  avatarText: { color: colors.primary.gold, fontSize: 14, fontWeight: typography.fontWeights.semibold },
  senderText: { flex: 1, minWidth: 0 },
  senderLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  senderName: { flexShrink: 1, fontSize: typography.fontSizes.md, fontWeight: typography.fontWeights.semibold, color: colors.text.primary },
  senderAddress: { fontSize: typography.fontSizes.xs, color: colors.text.tertiary, marginTop: 1 },
  senderDate: { fontSize: typography.fontSizes.xs, color: colors.text.tertiary },
  funnelChip: {
    fontSize: 10, lineHeight: 13, color: colors.primary.gold, backgroundColor: colors.primary.gold + '26',
    paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, overflow: 'hidden',
  },
  star: { padding: 4 },
  deleted: { fontSize: typography.fontSizes.sm, color: colors.status.warning },
  metaCard: {
    padding: spacing.md, gap: spacing.sm, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border.default,
    backgroundColor: colors.background.secondary,
  },
  metaRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  metaContent: { flex: 1 },
  metaLabel: { fontSize: typography.fontSizes.xs, color: colors.text.tertiary, marginBottom: 2 },
  metaValue: { fontSize: typography.fontSizes.sm, color: colors.text.primary, lineHeight: 20 },
  attachmentsHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  attachmentRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 4 },
  attachmentName: { flex: 1, fontSize: typography.fontSizes.sm, color: colors.text.primary },
  iconButton: { padding: spacing.sm },
  problemText: { fontSize: typography.fontSizes.xs, color: colors.status.warning },
  link: { fontSize: typography.fontSizes.sm, color: colors.primary.gold, fontWeight: typography.fontWeights.semibold },
  muted: { fontSize: typography.fontSizes.xs, color: colors.text.tertiary },
  errorText: { fontSize: typography.fontSizes.md, color: colors.text.secondary, textAlign: 'center' },
  retryButton: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: borderRadius.md, backgroundColor: colors.primary.gold },
  retryButtonText: { color: colors.background.primary, fontWeight: typography.fontWeights.semibold },
  actions: {
    flexDirection: 'row', paddingTop: spacing.xs, paddingHorizontal: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border.default,
    backgroundColor: colors.background.secondary,
  },
  action: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: 52 },
  actionDisabled: { opacity: 0.35 },
  actionIcon: { flexDirection: 'row', alignItems: 'center' },
  actionIconSecond: { marginLeft: -12 },
  actionText: { fontSize: typography.fontSizes.xs, color: colors.text.secondary },
});
