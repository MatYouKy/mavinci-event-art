import React, { useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { borderRadius, colors, spacing, typography } from '../../theme';
import { navigateToInquiry, navigateToMeeting, navigateToTask } from '../../navigation/navigationRef';
import { VOICE_KIND_LABEL, voicePost, type VoiceReply } from '../../lib/voiceApi';

/*
 * „Głosem” — szybki wpis spotkania, zadania albo zapytania (u354, docs/voice-capture.md). Tekst dyktuje się mikrofonem
 * klawiatury (bez dodatkowych uprawnień aplikacji); serwer CRM rozpoznaje rodzaj i szczegóły, zapisuje wpis i odpowiada
 * zdaniem potwierdzenia. Sprzeczna data → wybór terminu jednym stuknięciem. Ten sam mechanizm co skrót Siri na zegarku.
 * `variant`: `card` — przycisk na karcie, `icon` — ikona w nagłówku (Spotkania), `none` — bez przycisku, okno otwierane z zewnątrz
 * (`visible` + `onClose`, szybkie akcje obok dzwonka); `onSaved` — np. odświeżenie listy.
 */

const EXAMPLES = [
  'Spotkanie w środę od 12 do 13 w hotelu Omega z Janem Kowalskim',
  'Zadanie: wysłać ofertę do Hotelu Omega do piątku',
  'Zapytanie od Jana Kowalskiego: konferencja 14 maja, 120 osób',
  'Zadanie z ostatnim numerem: oddzwonić jutro o 10',
  'Zadanie: przygotować sprzęt na piątek, dodaj do zadania Mariusza Jeglińskiego',
];

type Props = {
  variant?: 'card' | 'icon' | 'none';
  onSaved?: (reply: VoiceReply) => void;
  /** Tylko `variant="none"`: okno otwarte z zewnątrz. */
  visible?: boolean;
  onClose?: () => void;
};

export default function VoiceCapture({ variant = 'card', onSaved, visible, onClose }: Props) {
  const [ownOpen, setOwnOpen] = useState(false);
  const controlled = variant === 'none';
  const open = controlled ? Boolean(visible) : ownOpen;
  const setOpen = (value: boolean) => { if (controlled) { if (!value) onClose?.(); } else setOwnOpen(value); };
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<VoiceReply | null>(null);
  const [error, setError] = useState('');
  const input = useRef<TextInput>(null);

  const reset = () => { setText(''); setResult(null); setError(''); };
  const close = () => { setOpen(false); reset(); };

  const run = async (call: () => Promise<VoiceReply>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const reply = await call();
      if (reply.status === 'failed') { setError(reply.speech); setResult(null); } else setResult(reply);
      if (reply.status === 'created') onSaved?.(reply);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Nie udało się zapisać wpisu.');
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    const value = text.trim();
    if (!value) { setError('Podyktuj albo wpisz, co zapisać.'); return; }
    void run(() => voicePost<VoiceReply>('capture', { text: value }));
  };
  const choose = (option: string) => void run(() => voicePost<VoiceReply>('choose', { requestId: result?.requestId, option }));

  const openRecord = () => {
    const record = result?.record;
    if (!record) return;
    close();
    setTimeout(() => {
      if (record.kind === 'meeting') navigateToMeeting(record.id);
      else if (record.kind === 'inquiry') navigateToInquiry(record.id);
      else navigateToTask(record.id);
    }, 250);
  };

  return (
    <>
      {variant === 'none' ? null : variant === 'icon' ? (
        <TouchableOpacity style={styles.iconButton} onPress={() => setOpen(true)} accessibilityLabel="Szybki wpis głosem">
          <Feather name="mic" size={18} color={colors.primary.gold} />
        </TouchableOpacity>
      ) : (
        <TouchableOpacity style={styles.card} onPress={() => setOpen(true)} accessibilityRole="button">
          <View style={styles.cardIcon}><Feather name="mic" size={20} color={colors.background.primary} /></View>
          <View style={styles.flex}>
            <Text style={styles.cardTitle}>Głosem</Text>
            <Text style={styles.cardDetail}>Spotkanie, zadanie albo zapytanie — powiedz, CRM zapisze</Text>
          </View>
          <Feather name="chevron-right" size={18} color={colors.text.tertiary} />
        </TouchableOpacity>
      )}

      <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
        <KeyboardAvoidingView style={styles.sheet} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.header}>
            <Text style={styles.title}>Szybki wpis</Text>
            <TouchableOpacity onPress={close} accessibilityLabel="Zamknij"><Feather name="x" size={22} color={colors.text.secondary} /></TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            {result?.status === 'created' ? (
              <View style={styles.done}>
                <View style={styles.row}>
                  <Feather name="check-circle" size={22} color={colors.primary.gold} />
                  <Text style={styles.doneKind}>{result.kind ? VOICE_KIND_LABEL[result.kind] : 'Zapisano'}</Text>
                </View>
                <Text style={styles.text} selectable>{result.speech}</Text>
                <Text style={styles.muted}>Szczegóły możesz uzupełnić później.</Text>
                <View style={styles.row}>
                  {result.record ? (
                    <TouchableOpacity style={styles.primary} onPress={openRecord}><Feather name="external-link" size={16} color={colors.background.primary} /><Text style={styles.primaryText}>Otwórz</Text></TouchableOpacity>
                  ) : null}
                  <TouchableOpacity style={styles.secondary} onPress={() => { reset(); setTimeout(() => input.current?.focus(), 100); }}><Text style={styles.secondaryText}>Nowy wpis</Text></TouchableOpacity>
                </View>
              </View>
            ) : result?.status === 'needs_choice' ? (
              <View style={styles.done}>
                <Text style={styles.text}>{result.question || 'Który termin?'}</Text>
                {result.options.map((option) => (
                  <TouchableOpacity key={option} style={styles.option} onPress={() => choose(option)} disabled={busy}>
                    <Feather name="calendar" size={16} color={colors.primary.gold} /><Text style={styles.optionText}>{option}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : (
              <>
                <Text style={styles.muted}>Stuknij mikrofon na klawiaturze i powiedz, co zapisać. Zacznij od słowa „spotkanie”, „zadanie” albo „zapytanie”.</Text>
                <TextInput
                  ref={input}
                  value={text}
                  onChangeText={(value) => { setText(value); if (error) setError(''); }}
                  autoFocus
                  multiline
                  maxLength={1000}
                  placeholder="Spotkanie w środę od 12 do 13 w hotelu Omega…"
                  placeholderTextColor={colors.text.tertiary}
                  style={styles.input}
                />
                {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
                <TouchableOpacity style={[styles.primary, styles.save, (!text.trim() || busy) && styles.disabled]} onPress={save} disabled={busy}>
                  <Feather name="check" size={16} color={colors.background.primary} /><Text style={styles.primaryText}>Zapisz</Text>
                </TouchableOpacity>
                <Text style={[styles.muted, styles.examplesTitle]}>Przykłady</Text>
                {EXAMPLES.map((example) => <Text key={example} style={styles.example}>„{example}”</Text>)}
                <Text style={styles.muted}>„Z ostatnim numerem” łączy wpis z ostatnią rozmową wykonaną z aplikacji Mavinci (przycisk „Zadzwoń”).</Text>
              </>
            )}
          </ScrollView>
          {busy ? (
            <View style={[StyleSheet.absoluteFill, styles.busy]}>
              <View style={styles.busyBox}>
                <ActivityIndicator size="large" color={colors.primary.gold} />
                <Text style={styles.text}>Zapisuję…</Text>
              </View>
            </View>
          ) : null}
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  iconButton: {
    width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: colors.primary.gold + '60',
    justifyContent: 'center', alignItems: 'center',
  },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginHorizontal: spacing.md, marginBottom: spacing.md,
    padding: spacing.md, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.border.hover, backgroundColor: colors.background.tertiary,
  },
  cardIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primary.gold, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontFamily: 'MBFAtom', textTransform: 'uppercase', fontSize: typography.fontSizes.md, color: colors.text.primary },
  cardDetail: { fontSize: typography.fontSizes.xs, color: colors.text.secondary, marginTop: 2 },
  sheet: { flex: 1, backgroundColor: colors.background.primary },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg,
    borderBottomWidth: 1, borderBottomColor: colors.border.default,
  },
  title: { fontFamily: 'MBFAtom', textTransform: 'uppercase', fontSize: typography.fontSizes.lg, color: colors.text.primary },
  body: { padding: spacing.lg, gap: spacing.md },
  text: { fontSize: typography.fontSizes.md, color: colors.text.primary, lineHeight: 22 },
  muted: { fontSize: typography.fontSizes.sm, color: colors.text.secondary, lineHeight: 20 },
  input: {
    minHeight: 120, padding: spacing.md, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.border.hover,
    backgroundColor: colors.background.tertiary, color: colors.text.primary, fontSize: typography.fontSizes.md, textAlignVertical: 'top',
  },
  error: { color: colors.status.error, fontSize: typography.fontSizes.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexWrap: 'wrap' },
  primary: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.sm + 4,
    paddingHorizontal: spacing.lg, borderRadius: borderRadius.md, backgroundColor: colors.primary.gold,
  },
  primaryText: { color: colors.background.primary, fontSize: typography.fontSizes.md, fontWeight: typography.fontWeights.semibold },
  save: { alignSelf: 'stretch' },
  disabled: { opacity: 0.5 },
  secondary: { paddingVertical: spacing.sm + 4, paddingHorizontal: spacing.lg, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.primary.gold + '50' },
  secondaryText: { color: colors.primary.gold, fontSize: typography.fontSizes.md },
  done: { gap: spacing.md, padding: spacing.md, borderRadius: borderRadius.md, backgroundColor: colors.background.tertiary },
  doneKind: { fontFamily: 'MBFAtom', textTransform: 'uppercase', fontSize: typography.fontSizes.md, color: colors.primary.gold },
  option: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderRadius: borderRadius.md,
    borderWidth: 1, borderColor: colors.border.hover, backgroundColor: colors.background.elevated,
  },
  optionText: { color: colors.text.primary, fontSize: typography.fontSizes.md },
  examplesTitle: { marginTop: spacing.sm, fontWeight: typography.fontWeights.medium },
  example: { fontSize: typography.fontSizes.sm, color: colors.text.tertiary, fontStyle: 'italic' },
  busy: { backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  busyBox: { alignItems: 'center', gap: spacing.md, padding: spacing.lg, borderRadius: borderRadius.lg, backgroundColor: colors.background.elevated },
});
