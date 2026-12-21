import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { borderRadius, colors, spacing, typography } from '../theme';
import { useAuth } from '../contexts/AuthContext';
import { canCreateInquiry, canView } from '../lib/permissions';
import { navigateToNewMeeting, navigateToNewTask } from '../navigation/navigationRef';
import VoiceCapture from './Voice/VoiceCapture';
import NewInquiryModal from '../screens/NewInquiryModal';

/*
 * Szybkie akcje — przycisk „+” obok dzwonka w nagłówku (20.12.2026, zamiast karty „Głosem” na Pulpicie).
 * Głosem (spotkanie, zadanie albo zapytanie jednym zdaniem), Zadanie, Zapytanie, Spotkanie. Pozycje tylko przy uprawnieniach
 * (jak w menu): zadania — `tasks`, spotkania — `calendar`, zapytania — `canCreateInquiry`.
 */

type Action = 'voice' | 'task' | 'inquiry' | 'meeting';

export default function QuickActions() {
  const { employee } = useAuth();
  const insets = useSafeAreaInsets();
  const [menu, setMenu] = useState(false);
  const [voice, setVoice] = useState(false);
  const [inquiry, setInquiry] = useState(false);

  const items: { key: Action; icon: keyof typeof Feather.glyphMap; label: string; detail: string }[] = [
    { key: 'voice', icon: 'mic', label: 'Głosem', detail: 'Spotkanie, zadanie albo zapytanie — powiedz, CRM zapisze' },
    ...(canView(employee, 'tasks') ? [{ key: 'task' as const, icon: 'check-square' as const, label: 'Zadanie', detail: 'Nowe zadanie na Twojej tablicy' }] : []),
    ...(canCreateInquiry(employee) ? [{ key: 'inquiry' as const, icon: 'phone-call' as const, label: 'Zapytanie', detail: 'Nowe zapytanie od klienta' }] : []),
    ...(canView(employee, 'calendar') ? [{ key: 'meeting' as const, icon: 'users' as const, label: 'Spotkanie', detail: 'Nowe spotkanie w kalendarzu' }] : []),
  ];

  const pick = (key: Action) => {
    setMenu(false);
    // Kolejne okno dopiero po zamknięciu menu (iOS nie pokaże dwóch okien naraz).
    setTimeout(() => {
      if (key === 'voice') setVoice(true);
      else if (key === 'inquiry') setInquiry(true);
      else if (key === 'task') navigateToNewTask();
      else navigateToNewMeeting();
    }, 350);
  };

  return (
    <>
      <TouchableOpacity
        onPress={() => setMenu(true)}
        style={styles.button}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Szybkie akcje: głosem, zadanie, zapytanie, spotkanie"
      >
        <Feather name="plus" size={20} color={colors.background.primary} />
      </TouchableOpacity>

      <Modal visible={menu} transparent animationType="fade" onRequestClose={() => setMenu(false)}>
        <Pressable style={styles.backdrop} onPress={() => setMenu(false)} accessibilityLabel="Zamknij">
          <Pressable style={[styles.sheet, { paddingBottom: spacing.lg + insets.bottom }]} onPress={() => {}}>
            <View style={styles.handle} />
            <Text style={styles.title}>Szybkie akcje</Text>
            {items.map((item) => (
              <TouchableOpacity key={item.key} style={styles.row} onPress={() => pick(item.key)} accessibilityRole="button">
                <View style={[styles.icon, item.key === 'voice' && styles.iconVoice]}>
                  <Feather name={item.icon} size={18} color={item.key === 'voice' ? colors.background.primary : colors.primary.gold} />
                </View>
                <View style={styles.flex}>
                  <Text style={styles.label}>{item.label}</Text>
                  <Text style={styles.detail} numberOfLines={1}>{item.detail}</Text>
                </View>
                <Feather name="chevron-right" size={18} color={colors.text.tertiary} />
              </TouchableOpacity>
            ))}
          </Pressable>
        </Pressable>
      </Modal>

      <VoiceCapture variant="none" visible={voice} onClose={() => setVoice(false)} />
      <NewInquiryModal visible={inquiry} onClose={() => setInquiry(false)} onSaved={() => setInquiry(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  button: {
    width: 30, height: 30, borderRadius: 15, backgroundColor: colors.primary.gold,
    alignItems: 'center', justifyContent: 'center', marginRight: 18,
  },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: {
    paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.sm,
    borderTopLeftRadius: borderRadius.lg, borderTopRightRadius: borderRadius.lg, backgroundColor: colors.background.secondary,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border.hover, marginBottom: spacing.sm },
  title: { fontFamily: 'MBFAtom', textTransform: 'uppercase', fontSize: typography.fontSizes.lg, color: colors.text.primary, marginBottom: spacing.xs },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderRadius: borderRadius.md,
    borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.background.tertiary,
  },
  icon: {
    width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: colors.primary.gold + '60',
  },
  iconVoice: { backgroundColor: colors.primary.gold, borderColor: colors.primary.gold },
  label: { fontSize: typography.fontSizes.md, color: colors.text.primary, fontWeight: typography.fontWeights.medium },
  detail: { fontSize: typography.fontSizes.xs, color: colors.text.secondary, marginTop: 2 },
});
