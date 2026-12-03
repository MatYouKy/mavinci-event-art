import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { WebView } from 'react-native-webview';
import { Feather } from '@expo/vector-icons';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import RecipientInput from '../components/RecipientInput';
import { DateTimeField, Label, Segmented, SelectField, SmallButton, kit, useNotice } from '../components/Inquiries/InquiryKit';
import { plannedAt } from '../lib/inquiryFunnel';
import { pickMaterialDocuments, pickMaterialMedia } from '../lib/materialsApi';
import {
  MAX_MAIL_ATTACHMENTS_BYTES, forwardSubject, loadMailInfo, mailAttachmentUrl, mailAttachments, mailDetail, mailSizeLabel, mailboxes,
  preferredSender, previewMail, replyAllCopies, replySubject, sendMail, sendingAccounts, senderName, validAddressList,
  type MailDetail, type MailDraft, type MailInfo, type MailOutgoingFile, type MailType,
} from '../lib/mailApi';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { borderRadius, colors, ink, spacing, typography } from '../theme';

/*
 * Nowa wiadomość, odpowiedź, odpowiedź wszystkim i przekazanie — jak okno wysyłki w CRM (`ComposeEmailModal`) i na Macu:
 * skrzynka nadawcy (z odpowiedzi — skrzynka, na którą przyszła wiadomość, poza systemową), Do / DW / UDW z podpowiedziami
 * adresatów, temat, treść (stopkę skrzynki i cytat oryginału dodaje serwer — „Podgląd”), załączniki (pliki, zdjęcia, aparat;
 * przy przekazaniu — załączniki oryginału), wysyłka teraz albo o wybranej porze. Odpowiedź trafia do wątku (In-Reply-To,
 * References), przekazanie — z oryginałem pod treścią.
 */

export type MailComposeMode = 'new' | 'reply' | 'replyAll' | 'forward';
type ComposeField = 'account' | 'to' | 'subject' | 'text';
type ComposeRoute = RouteProp<RootStackParamList, 'MailCompose'>;

type ComposeFile = { uri: string; name: string; mimeType: string; size: number; original?: boolean };

const TITLES: Record<MailComposeMode, string> = {
  new: 'Nowa wiadomość',
  reply: 'Odpowiedź',
  replyAll: 'Odpowiedź wszystkim',
  forward: 'Przekazanie',
};

const mailDate = (value: string | null | undefined) => {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('pl-PL', { day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

/** Bezpieczna nazwa pliku w katalogu tymczasowym. */
const safeName = (name: string) => name.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 120) || 'zalacznik';

export default function MailComposeScreen() {
  const route = useRoute<ComposeRoute>();
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const notice = useNotice();
  const params = route.params ?? { mode: 'new' as const };
  const mode: MailComposeMode = params.mode ?? 'new';

  const [info, setInfo] = useState<MailInfo | null>(null);
  const [original, setOriginal] = useState<MailDetail | null>(null);
  const [loadProblem, setLoadProblem] = useState('');
  const [loading, setLoading] = useState(true);
  const [accountId, setAccountId] = useState('');
  const [to, setTo] = useState(params.to ?? '');
  const [cc, setCc] = useState('');
  const [bcc, setBcc] = useState('');
  const [copies, setCopies] = useState(false);
  // Nowa wiadomość z tematem z miejsca, z którego ją otwarto (np. „Napisz” do klienta zapytania bez uprawnień do zapytania).
  const [subject, setSubject] = useState(params.subject ?? '');
  const [text, setText] = useState('');
  const [files, setFiles] = useState<ComposeFile[]>([]);
  const [filesNote, setFilesNote] = useState('');
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [scheduledAt, setScheduledAt] = useState(new Date(plannedAt(1, 8)));
  const [preview, setPreview] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  // Puste albo błędne wymagane pola po próbie wysyłki — czerwona ramka i podpowiedź przy polu (jak na Macu i w CRM).
  const [invalid, setInvalid] = useState<Partial<Record<ComposeField, string>>>({});
  const [quoteOpen, setQuoteOpen] = useState(false);
  const sent = useRef(false);
  const cacheFiles = useRef<string[]>([]);

  useLayoutEffect(() => {
    navigation.setOptions({ title: TITLES[mode].toLocaleUpperCase('pl-PL') });
  }, [mode, navigation]);

  // Pliki pobrane z przekazywanej wiadomości — usunięte po zamknięciu okna.
  useEffect(() => () => {
    for (const uri of cacheFiles.current) void FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadProblem('');
    try {
      const mailInfo = await loadMailInfo();
      setInfo(mailInfo);
      if (!sendingAccounts(mailInfo).length) {
        setLoadProblem('Nie masz skrzynki, z której możesz wysyłać wiadomości.');
        return;
      }
      if (mode === 'new' || !params.messageId) {
        setAccountId(preferredSender(mailInfo, [params.accountId]));
        return;
      }
      const type: MailType = params.type ?? 'received';
      const detail = await mailDetail(params.messageId, type);
      setOriginal(detail);
      setAccountId(preferredSender(mailInfo, [detail.email_account_id, params.accountId]));
      const own = mailboxes(mailInfo).map((account) => account.email_address);
      if (mode === 'forward') {
        setSubject(forwardSubject(detail.subject || ''));
        // Załączniki oryginału do załączników wiadomości (jak „Przekaż” w Thunderbirdzie i na Macu).
        if (detail.type === 'received' || detail.type === 'sent') {
          const { files: originals, problem: syncProblem } = await mailAttachments(detail);
          const added: ComposeFile[] = [];
          const failed: string[] = [];
          let total = 0;
          for (const file of originals) {
            try {
              const size = Number(file.size_bytes) || 0;
              if (total + size > MAX_MAIL_ATTACHMENTS_BYTES) { failed.push(file.filename); continue; }
              const url = await mailAttachmentUrl(file.storage_path);
              const target = `${FileSystem.cacheDirectory || ''}mail-forward-${Date.now()}-${added.length}-${safeName(file.filename)}`;
              const result = await FileSystem.downloadAsync(url, target);
              if (result.status !== 200) throw new Error('download');
              cacheFiles.current.push(target);
              total += size;
              added.push({ uri: target, name: file.filename, mimeType: file.content_type || 'application/octet-stream', size, original: true });
            } catch {
              failed.push(file.filename);
            }
          }
          setFiles(added);
          const notes = [syncProblem || '', failed.length ? `Nie udało się dołączyć: ${failed.join(', ')}.` : ''].filter(Boolean);
          setFilesNote(notes.join(' '));
        }
      } else {
        setSubject(replySubject(detail.subject || ''));
        const recipient = detail.type === 'sent' ? detail.to : detail.replyAddress;
        setTo(recipient || '');
        if (mode === 'replyAll') {
          const others = replyAllCopies(detail, recipient || '', own);
          if (others) { setCc(others); setCopies(true); }
        }
      }
    } catch (cause) {
      setLoadProblem(cause instanceof Error ? cause.message : 'Nie udało się przygotować wiadomości.');
    } finally {
      setLoading(false);
    }
    // Parametry okna nie zmieniają się w trakcie (nowe okno — nowy ekran).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { void load(); }, [load]);

  const dirty = Boolean(text.trim() || (mode === 'new' && (to.trim() || subject.trim())) || files.some((file) => !file.original));

  // Zamknięcie z napisaną treścią — potwierdzenie (jak „Odrzucić wiadomość?” w Mail).
  useEffect(() => navigation.addListener('beforeRemove', (event: { preventDefault: () => void; data: { action: unknown } }) => {
    if (sent.current || !dirty || notice.busy) {
      if (notice.busy) event.preventDefault();
      return;
    }
    event.preventDefault();
    Alert.alert('Odrzucić wiadomość?', 'Napisana treść i dodane pliki nie zostaną zapisane.', [
      { text: 'Pisz dalej', style: 'cancel' },
      { text: 'Odrzuć', style: 'destructive', onPress: () => navigation.dispatch(event.data.action) },
    ]);
  }), [dirty, navigation, notice.busy]);

  const accounts = useMemo(() => sendingAccounts(info), [info]);
  const total = files.reduce((sum, file) => sum + file.size, 0);
  const tooLarge = total > MAX_MAIL_ATTACHMENTS_BYTES;

  const draft = (): MailDraft => ({
    accountId, to, cc: copies ? cc : '', bcc: copies ? bcc : '', subject: subject.trim(), text,
    reply: original && mode !== 'forward' ? { id: original.id, type: original.type } : null,
    forward: original && mode === 'forward' ? { id: original.id, type: original.type } : null,
  });

  const addFiles = async (source: 'documents' | 'library' | 'camera') => {
    setProblem('');
    try {
      const picked = source === 'documents' ? await pickMaterialDocuments() : await pickMaterialMedia(source);
      if (!picked.length) return;
      setFiles((current) => {
        const known = new Set(current.map((file) => file.uri));
        const next = [...current, ...picked.filter((file) => !known.has(file.uri)).map((file) => ({
          uri: file.uri, name: file.name, mimeType: file.mimeType, size: file.size,
        }))];
        if (next.length > 20) setProblem('Do wiadomości można dołączyć najwyżej 20 plików.');
        return next.slice(0, 20);
      });
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : 'Nie udało się dodać plików.');
    }
  };

  const fieldProblems = (): Partial<Record<ComposeField, string>> => {
    const next: Partial<Record<ComposeField, string>> = {};
    if (!accounts.some((account) => account.id === accountId)) next.account = 'Wybierz skrzynkę, z której wysyłasz wiadomość.';
    if (!to.trim()) next.to = 'Podaj adresata wiadomości.';
    else if (!validAddressList(to)) next.to = 'Sprawdź adresy — kilka adresów oddziel przecinkiem.';
    if (!subject.trim()) next.subject = 'Podaj temat wiadomości.';
    // Przekazanie może iść bez własnego tekstu (jak w Thunderbirdzie) — treścią jest przekazywana wiadomość.
    if (!text.trim() && mode !== 'forward') next.text = 'Napisz treść wiadomości.';
    return next;
  };

  useEffect(() => {
    setInvalid((current) => {
      if (!Object.keys(current).length) return current;
      const next = { ...current };
      if (next.account && accounts.some((account) => account.id === accountId)) delete next.account;
      if (next.to && to.trim() && validAddressList(to)) delete next.to;
      if (next.subject && subject.trim()) delete next.subject;
      if (next.text && text.trim()) delete next.text;
      return Object.keys(next).length === Object.keys(current).length ? current : next;
    });
  }, [accounts, accountId, to, subject, text]);

  const validate = (): string => {
    const fields = fieldProblems();
    setInvalid(fields);
    if (Object.keys(fields).length) return 'Uzupełnij pola zaznaczone na czerwono.';
    if ((copies && cc.trim() && !validAddressList(cc)) || (copies && bcc.trim() && !validAddressList(bcc))) {
      return 'Sprawdź adresy e-mail w DW / UDW (kilka adresów oddziel przecinkiem).';
    }
    if (when === 'later' && scheduledAt.getTime() < Date.now() + 60_000) return 'Termin wysyłki musi przypadać w przyszłości.';
    if (tooLarge) return 'Łączny rozmiar załączników przekracza 25 MB.';
    return '';
  };

  const showPreview = async () => {
    setProblem('');
    if (!accountId) { setInvalid((current) => ({ ...current, account: 'Wybierz skrzynkę, z której wysyłasz wiadomość.' })); return; }
    const html = await notice.run('Przygotowywanie podglądu ze stopką…', () => previewMail(draft()));
    if (html !== null) setPreview(html);
  };

  const send = async () => {
    const issue = validate();
    if (issue) { setProblem(issue); return; }
    setProblem('');
    const later = when === 'later' ? scheduledAt.toISOString() : null;
    const result = await notice.run(later ? 'Planowanie wysyłki…' : 'Wysyłanie wiadomości…', async () => {
      const attachments: MailOutgoingFile[] = [];
      for (const file of files) {
        attachments.push({
          filename: file.name, contentType: file.mimeType,
          content: await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 }),
        });
      }
      return sendMail(draft(), attachments, later);
    });
    if (!result) return;
    sent.current = true;
    notice.notify(result.scheduled && result.scheduledAt
      ? `Wiadomość zostanie wysłana ${mailDate(result.scheduledAt)}`
      : 'Wiadomość wysłana');
    setTimeout(() => { if (navigation.canGoBack()) navigation.goBack(); }, 900);
  };

  if (loading) {
    return <View style={styles.center}><ActivityIndicator size="large" color={colors.primary.gold} /></View>;
  }
  if (loadProblem) {
    return (
      <View style={styles.center}>
        <Feather name="alert-circle" size={40} color={colors.status.error} />
        <Text style={styles.problem}>{loadProblem}</Text>
        <View style={kit.row}>
          <SmallButton label="Zamknij" icon="x" onPress={() => navigation.goBack()} />
          <SmallButton label="Spróbuj ponownie" icon="refresh-cw" primary onPress={() => void load()} />
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Label>Od</Label>
        <View style={invalid.account ? styles.invalidBox : null}>
          <SelectField value={accountId} onChange={setAccountId} placeholder="Wybierz skrzynkę"
            options={accounts.map((account) => ({
              id: account.id, label: account.account_name || account.email_address, detail: account.email_address,
            }))} />
        </View>
        {invalid.account ? <Text style={styles.fieldError}>{invalid.account}</Text> : null}
        <Label>Do</Label>
        <RecipientInput value={to} onChangeText={setTo} style={[kit.input, invalid.to ? styles.invalid : null]} placeholder="Imię, nazwisko, firma albo adres e-mail"
          placeholderTextColor={ink(0.35)} accessibilityLabel="Do" />
        {invalid.to ? <Text style={styles.fieldError}>{invalid.to}</Text> : null}
        {copies ? (
          <>
            <Label>DW</Label>
            <RecipientInput value={cc} onChangeText={setCc} style={kit.input} placeholder="Opcjonalnie" placeholderTextColor={ink(0.35)} accessibilityLabel="DW" />
            <Label>UDW</Label>
            <RecipientInput value={bcc} onChangeText={setBcc} style={kit.input} placeholder="Opcjonalnie" placeholderTextColor={ink(0.35)} accessibilityLabel="UDW" />
          </>
        ) : (
          <TouchableOpacity onPress={() => setCopies(true)} accessibilityRole="button"><Text style={kit.link}>Dodaj DW / UDW</Text></TouchableOpacity>
        )}
        <Label>Temat</Label>
        <TextInput value={subject} onChangeText={setSubject} style={[kit.input, invalid.subject ? styles.invalid : null]} placeholder="Temat wiadomości" placeholderTextColor={ink(0.35)} />
        {invalid.subject ? <Text style={styles.fieldError}>{invalid.subject}</Text> : null}
        <Label>Wiadomość</Label>
        <TextInput value={text} onChangeText={setText} multiline style={[kit.input, styles.message, invalid.text ? styles.invalid : null]}
          placeholder={mode === 'forward' ? 'Treść wiadomości (opcjonalnie)' : 'Treść wiadomości'}
          placeholderTextColor={ink(0.35)} autoFocus={mode === 'reply' || mode === 'replyAll'} textAlignVertical="top" />
        {invalid.text ? <Text style={styles.fieldError}>{invalid.text}</Text> : null}
        <Text style={kit.muted}>
          Stopka wybranej skrzynki{original ? (mode === 'forward' ? ' i przekazywana wiadomość' : ' i cytat wiadomości') : ''} zostaną dodane pod treścią — zobacz „Podgląd”.
        </Text>

        {original ? (
          <View style={styles.quote}>
            <TouchableOpacity style={styles.quoteHead} onPress={() => setQuoteOpen((value) => !value)} accessibilityRole="button" accessibilityState={{ expanded: quoteOpen }}>
              <Feather name={mode === 'forward' ? 'corner-up-right' : 'corner-up-left'} size={16} color={colors.primary.gold} />
              <View style={kit.flex}>
                <Text style={styles.quoteTitle} numberOfLines={1}>{original.subject || '(bez tematu)'}</Text>
                <Text style={kit.muted} numberOfLines={1}>{[senderName(original.from), mailDate(original.date)].filter(Boolean).join(' · ')}</Text>
              </View>
              <Feather name={quoteOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.text.tertiary} />
            </TouchableOpacity>
            {quoteOpen ? <Text style={styles.quoteBody} selectable numberOfLines={30}>{original.body || original.preview || 'Brak treści.'}</Text> : null}
          </View>
        ) : null}

        <Label>Załączniki ({files.length}{files.length ? ` · ${mailSizeLabel(total)}` : ''})</Label>
        {files.map((file) => (
          <View key={file.uri} style={styles.file}>
            <Feather name="paperclip" size={16} color={colors.text.tertiary} />
            <Text style={[kit.text, kit.flex]} numberOfLines={1}>{file.name}</Text>
            <Text style={kit.muted}>{mailSizeLabel(file.size)}</Text>
            <TouchableOpacity onPress={() => setFiles((current) => current.filter((entry) => entry.uri !== file.uri))} style={kit.iconButton}
              accessibilityLabel={`Usuń załącznik ${file.name}`}>
              <Feather name="trash-2" size={16} color={colors.status.error} />
            </TouchableOpacity>
          </View>
        ))}
        {filesNote ? <Text style={kit.warningText}>{filesNote}</Text> : null}
        <View style={kit.wrap}>
          <SmallButton label="Pliki…" icon="paperclip" disabled={Boolean(notice.busy)} onPress={() => void addFiles('documents')} />
          <SmallButton label="Zdjęcia…" icon="image" disabled={Boolean(notice.busy)} onPress={() => void addFiles('library')} />
          <SmallButton label="Aparat" icon="camera" disabled={Boolean(notice.busy)} onPress={() => void addFiles('camera')} />
        </View>
        {tooLarge ? <Text style={kit.warningText}>Łączny rozmiar załączników przekracza 25 MB.</Text> : null}

        <Label>Wysyłka</Label>
        <Segmented value={when} onChange={setWhen} options={[{ id: 'now', label: 'Wyślij teraz' }, { id: 'later', label: 'Zaplanuj wysyłkę' }]} />
        {when === 'later' ? <DateTimeField value={scheduledAt} onChange={setScheduledAt} minimum={new Date()} /> : null}
        {problem ? <Text style={kit.warningText}>{problem}</Text> : null}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.sm }]}>
        <TouchableOpacity onPress={() => void showPreview()} disabled={Boolean(notice.busy)} style={[kit.secondary, notice.busy ? kit.disabled : null]} accessibilityRole="button">
          <Feather name="eye" size={16} color={colors.primary.gold} /><Text style={kit.secondaryText}>Podgląd</Text>
        </TouchableOpacity>
        <View style={kit.flex} />
        <TouchableOpacity onPress={() => void send()} disabled={Boolean(notice.busy)} style={[kit.primary, notice.busy ? kit.disabled : null]} accessibilityRole="button">
          <Feather name="send" size={16} color={colors.background.primary} />
          <Text style={kit.primaryText}>{when === 'later' ? 'Zaplanuj' : 'Wyślij'}</Text>
        </TouchableOpacity>
      </View>

      <Modal visible={preview !== null} animationType="slide" onRequestClose={() => setPreview(null)} supportedOrientations={['portrait', 'landscape']}>
        <View style={[styles.previewScreen, { paddingTop: insets.top }]}>
          <View style={styles.previewHeader}>
            <Text style={styles.previewTitle} numberOfLines={1}>Podgląd wiadomości</Text>
            <TouchableOpacity onPress={() => setPreview(null)} style={kit.iconButton} accessibilityLabel="Zamknij podgląd">
              <Feather name="x" size={22} color={colors.text.primary} />
            </TouchableOpacity>
          </View>
          {preview !== null ? <WebView originWhitelist={['*']} source={{ html: preview, baseUrl: '' }} style={styles.previewWeb} /> : null}
        </View>
      </Modal>
      {notice.overlay}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background.primary },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl, backgroundColor: colors.background.primary },
  problem: { fontSize: typography.fontSizes.md, color: colors.text.secondary, textAlign: 'center' },
  content: { padding: spacing.md, gap: spacing.sm, paddingBottom: spacing.xxl },
  message: { minHeight: 200, paddingTop: spacing.sm },
  invalid: { borderColor: colors.status.error, borderWidth: 1.5 },
  invalidBox: { borderRadius: borderRadius.lg, borderWidth: 1.5, borderColor: colors.status.error },
  fieldError: { fontSize: typography.fontSizes.xs, color: colors.status.error, marginTop: -2 },
  quote: { borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.background.secondary, overflow: 'hidden' },
  quoteHead: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md },
  quoteTitle: { fontSize: typography.fontSizes.sm, color: colors.text.primary, fontWeight: typography.fontWeights.semibold },
  quoteBody: { fontSize: typography.fontSizes.sm, lineHeight: 20, color: colors.text.secondary, paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  file: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingLeft: spacing.sm, borderRadius: borderRadius.md,
    backgroundColor: colors.background.secondary,
  },
  footer: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingTop: spacing.sm,
    borderTopWidth: 1, borderTopColor: colors.border.default, backgroundColor: colors.background.secondary,
  },
  previewScreen: { flex: 1, backgroundColor: colors.background.primary },
  previewHeader: {
    height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.md, gap: spacing.sm,
    borderBottomWidth: 1, borderBottomColor: colors.border.default, backgroundColor: colors.background.secondary,
  },
  previewTitle: { flex: 1, fontSize: typography.fontSizes.md, color: colors.text.primary, fontWeight: typography.fontWeights.semibold },
  previewWeb: { flex: 1, backgroundColor: '#ffffff' },
});
