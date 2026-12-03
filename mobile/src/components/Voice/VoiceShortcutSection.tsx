import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Feather } from '@expo/vector-icons';
import { borderRadius, colors, spacing, typography } from '../../theme';
import { shortcutKeys, voicePost, type ShortcutKey, type ShortcutSetup } from '../../lib/voiceApi';

/*
 * Ustawienia → „Siri i Apple Watch” (u354, docs/voice-capture.md): osobisty klucz do skrótu „Zapisz w Mavinci” — szybki wpis
 * głosem (spotkanie, zadanie, zapytanie) przyciskiem czynności na zegarku albo frazą „Cześć Mavinci” na iPhonie. Klucz widać tylko raz, przy
 * tworzeniu (kopiuj do skrótu); w bazie jest jego skrót. Te same klucze w CRM (Ustawienia → Ogólne) i na Macu.
 */

const date = (value: string | null) => (value ? new Date(value).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) : '');

export default function VoiceShortcutSection({ onNotify }: { onNotify: (text: string, error?: boolean) => void }) {
  const [keys, setKeys] = useState<ShortcutKey[] | null>(null);
  const [setup, setSetup] = useState<ShortcutSetup | null>(null);
  const [newKey, setNewKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const reply = await shortcutKeys();
      setKeys(reply.keys);
      setSetup(reply.setup);
      setError('');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Nie udało się wczytać kluczy.');
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const reply = await voicePost<{ key: string; keys: ShortcutKey[]; setup: ShortcutSetup }>('keyCreate', { label: 'iPhone i Apple Watch' });
      setKeys(reply.keys);
      setSetup(reply.setup);
      setNewKey(reply.key);
      setShowSteps(true);
      onNotify('Klucz utworzony — skopiuj go do skrótu.');
    } catch (failure) {
      onNotify(failure instanceof Error ? failure.message : 'Nie udało się utworzyć klucza.', true);
    } finally {
      setBusy(false);
    }
  };

  const revoke = (key: ShortcutKey) => Alert.alert('Wyłączyć klucz?', `Skrót z kluczem …${key.hint} przestanie działać.`, [
    { text: 'Anuluj', style: 'cancel' },
    { text: 'Wyłącz', style: 'destructive', onPress: async () => {
      setBusy(true);
      try {
        const reply = await voicePost<{ keys: ShortcutKey[] }>('keyRevoke', { id: key.id });
        setKeys(reply.keys);
        onNotify('Klucz wyłączony.');
      } catch (failure) {
        onNotify(failure instanceof Error ? failure.message : 'Nie udało się wyłączyć klucza.', true);
      } finally {
        setBusy(false);
      }
    } },
  ]);

  const copy = async (value: string, label: string) => {
    await Clipboard.setStringAsync(value);
    onNotify(label);
  };

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Siri i Apple Watch</Text>
      <View style={styles.card}>
        <Text style={styles.text}>
          Skrót „Zapisz w Mavinci”: naciskasz przycisk czynności na zegarku albo mówisz na iPhonie „Cześć Mavinci”, dyktujesz
          spotkanie, zadanie albo zapytanie — CRM zapisze je i odczyta potwierdzenie.
        </Text>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {!keys && !error ? <ActivityIndicator color={colors.primary.gold} /> : null}
        {keys?.map((key) => (
          <View key={key.id} style={styles.keyRow}>
            <Feather name="key" size={16} color={colors.primary.gold} />
            <View style={styles.flex}>
              <Text style={styles.text}>{key.label} · …{key.hint}</Text>
              <Text style={styles.detail}>{key.lastUsedAt ? `Ostatnio użyty: ${date(key.lastUsedAt)}` : `Utworzony: ${date(key.createdAt)} · jeszcze nieużyty`}</Text>
            </View>
            <TouchableOpacity onPress={() => revoke(key)} disabled={busy}><Text style={styles.danger}>Wyłącz</Text></TouchableOpacity>
          </View>
        ))}
        {newKey ? (
          <View style={styles.newKey}>
            <Text style={styles.detail}>Twój klucz — widoczny tylko teraz. Wklej go w skrócie po słowie „Bearer ” (ze spacją).</Text>
            <Text style={styles.mono} selectable>{newKey}</Text>
            <TouchableOpacity style={styles.primary} onPress={() => void copy(newKey, 'Klucz skopiowany.')}>
              <Feather name="copy" size={16} color={colors.background.primary} /><Text style={styles.primaryText}>Kopiuj klucz</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity style={styles.secondary} onPress={() => void create()} disabled={busy}>
            {busy ? <ActivityIndicator color={colors.primary.gold} /> : <Feather name="plus" size={16} color={colors.primary.gold} />}
            <Text style={styles.secondaryText}>Utwórz klucz do skrótu</Text>
          </TouchableOpacity>
        )}
        {setup ? (
          <>
            <TouchableOpacity style={styles.toggle} onPress={() => setShowSteps((value) => !value)}>
              <Text style={styles.secondaryText}>{showSteps ? 'Ukryj instrukcję' : 'Jak ustawić skrót'}</Text>
              <Feather name={showSteps ? 'chevron-up' : 'chevron-down'} size={16} color={colors.primary.gold} />
            </TouchableOpacity>
            {showSteps ? (
              <View style={styles.steps}>
                {setup.steps.map((step, index) => <Text key={step} style={styles.detail}>{index + 1}. {step}</Text>)}
                <TouchableOpacity onPress={() => void copy(setup.url, 'Adres skopiowany.')}><Text style={styles.link}>Kopiuj adres: {setup.url}</Text></TouchableOpacity>
                <Text style={styles.detail}>Przykłady: {setup.examples.map((example) => `„${example}”`).join(' · ')}</Text>
              </View>
            ) : null}
          </>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { padding: spacing.md },
  sectionTitle: {
    fontFamily: 'MBFAtom', fontSize: typography.fontSizes.sm, fontWeight: '400', color: colors.text.tertiary,
    textTransform: 'uppercase', marginBottom: spacing.md, paddingHorizontal: spacing.sm,
  },
  card: {
    backgroundColor: colors.background.secondary, padding: spacing.lg, borderRadius: borderRadius.md, borderWidth: 1,
    borderColor: colors.border.default, gap: spacing.md,
  },
  flex: { flex: 1 },
  text: { fontSize: typography.fontSizes.sm, color: colors.text.primary, lineHeight: 20 },
  detail: { fontSize: typography.fontSizes.xs, color: colors.text.tertiary, lineHeight: 18 },
  error: { fontSize: typography.fontSizes.sm, color: colors.status.error },
  danger: { fontSize: typography.fontSizes.sm, color: colors.status.error },
  keyRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  newKey: { gap: spacing.sm, padding: spacing.md, borderRadius: borderRadius.md, backgroundColor: colors.background.tertiary },
  mono: { fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), fontSize: typography.fontSizes.sm, color: colors.primary.gold },
  primary: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.sm + 2,
    borderRadius: borderRadius.md, backgroundColor: colors.primary.gold,
  },
  primaryText: { color: colors.background.primary, fontSize: typography.fontSizes.sm, fontWeight: typography.fontWeights.semibold },
  secondary: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.sm + 2,
    borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.primary.gold + '50',
  },
  secondaryText: { color: colors.primary.gold, fontSize: typography.fontSizes.sm },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  steps: { gap: spacing.sm },
  link: { fontSize: typography.fontSizes.xs, color: colors.primary.gold },
});
