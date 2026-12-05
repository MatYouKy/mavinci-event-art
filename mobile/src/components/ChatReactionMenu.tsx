import React, { useEffect, useRef, useState } from 'react';
import {
  Animated, Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, spacing, typography } from '../theme';

/*
 * Reakcje w komunikatorze jak w Messengerze (u361):
 * - przytrzymanie wiadomości — przyciemnione tło, wiadomość na wierzchu, nad nią pasek reakcji (sześć emotek i „+” z pełną
 *   listą), pod nią czynności (kopiuj, zaznacz);
 * - dotknięcie wiadomości — godzina i mała buźka obok dymka, buźka otwiera ten sam pasek reakcji (bez czynności);
 * - podwójne dotknięcie — ❤️ (drugi raz — usuwa);
 * - aktualna reakcja w pasku jest podświetlona, ponowne dotknięcie ją usuwa; dotknięcie reakcji pod dymkiem — kto zareagował,
 *   własną usuwasz jednym dotknięciem.
 * Te same emotki co w CRM i na Macu.
 */

export const CHAT_REACTIONS = ['❤️', '😂', '😮', '😢', '😡', '👍'];
const MORE_REACTIONS = [
  '😀', '😁', '😅', '🤣', '😊', '😍', '🥰', '😘', '😎', '🤩', '🤔', '🙄', '😴', '😭', '😤', '🥳',
  '😇', '🤗', '🙏', '👏', '🙌', '💪', '🔥', '🎉', '✅', '❌', '👌', '✌️', '🤝', '👀', '💯', '⭐',
  '🎵', '🍾', '🥂', '☕', '🚀', '💡', '📌', '🤞',
];

export type ChatBubbleFrame = { x: number; y: number; width: number; height: number };
export type ChatMenuAction = {
  key: string;
  label: string;
  icon: React.ComponentProps<typeof Feather>['name'];
  destructive?: boolean;
  onPress: () => void;
};

const BAR_HEIGHT = 52;
const ITEM = 42;
const GAP = 10;
// Komunikat (Alert) otwarty w trakcie zamykania okna na iPhonie się nie pokazuje — czynność startuje po zamknięciu menu.
const AFTER_CLOSE_MS = 320;

export default function ChatReactionMenu({ frame, isMine, current, bubble, actions, onReact, onClose }: {
  /** Położenie dymka na ekranie (`measureInWindow`); `null` — menu zamknięte. */
  frame: ChatBubbleFrame | null;
  isMine: boolean;
  /** Twoja obecna reakcja na tę wiadomość. */
  current: string | null;
  /** Dymek wiadomości na wierzchu przyciemnionego tła. */
  bubble: React.ReactNode;
  /** Czynności pod wiadomością (przytrzymanie); pusta lista — sam pasek reakcji (mała buźka). */
  actions: ChatMenuAction[];
  onReact: (emoji: string | null) => void;
  onClose: () => void;
}) {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [more, setMore] = useState(false);
  const pop = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!frame) return;
    setMore(false);
    pop.setValue(0);
    Animated.spring(pop, { toValue: 1, useNativeDriver: true, friction: 6, tension: 140 }).start();
  }, [frame, pop]);

  if (!frame) return null;

  const pick = (emoji: string) => {
    onClose();
    onReact(emoji === current ? null : emoji);
  };
  const run = (action: ChatMenuAction) => {
    onClose();
    setTimeout(action.onPress, AFTER_CLOSE_MS);
  };

  // Twoja reakcja spoza szóstki (wybrana z „+”) też stoi w pasku, podświetlona — dotknięcie ją zdejmuje.
  const quick = current && !CHAT_REACTIONS.includes(current) ? [...CHAT_REACTIONS, current] : CHAT_REACTIONS;
  const barWidth = Math.min(screenWidth - 2 * spacing.md, (quick.length + 1) * ITEM + 16);
  const clampX = (value: number, width: number) => Math.max(spacing.md, Math.min(value, screenWidth - spacing.md - width));
  const top = insets.top + 8;
  const bottom = screenHeight - insets.bottom - 8;
  // Dymek zostaje na swoim miejscu, chyba że wychodzi poza ekran — wtedy mieści się między paskiem a czynnościami.
  const bubbleHeight = Math.min(frame.height, screenHeight * 0.45);
  const actionsHeight = actions.length ? actions.length * 46 + 8 : 0;
  let bubbleTop = Math.max(frame.y, top + BAR_HEIGHT + GAP);
  bubbleTop = Math.min(bubbleTop, bottom - bubbleHeight - (actionsHeight ? actionsHeight + GAP : 0));
  const barTop = bubbleTop - BAR_HEIGHT - GAP;
  const barLeft = clampX(isMine ? frame.x + frame.width - barWidth : frame.x, barWidth);
  const actionsWidth = 230;
  const actionsLeft = clampX(isMine ? frame.x + frame.width - actionsWidth : frame.x, actionsWidth);
  const scale = pop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] });

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Zamknij reakcje" />

      <View pointerEvents="none" style={[styles.bubble, { top: bubbleTop, left: frame.x, width: frame.width, maxHeight: bubbleHeight }]}>
        {bubble}
      </View>

      {!more && (
        <Animated.View
          style={[styles.bar, { top: barTop, left: barLeft, width: barWidth, opacity: pop, transform: [{ scale }] }]}
        >
          {quick.map((emoji) => (
            <Pressable
              key={emoji}
              onPress={() => pick(emoji)}
              accessibilityRole="button"
              accessibilityLabel={emoji === current ? `Usuń reakcję ${emoji}` : `Reakcja ${emoji}`}
              style={({ pressed }) => [styles.item, emoji === current && styles.itemCurrent, pressed && styles.itemPressed]}
            >
              <Text style={styles.emoji}>{emoji}</Text>
            </Pressable>
          ))}
          <Pressable
            onPress={() => setMore(true)}
            accessibilityRole="button"
            accessibilityLabel="Więcej emotek"
            style={({ pressed }) => [styles.item, styles.plus, pressed && styles.itemPressed]}
          >
            <Feather name="plus" size={20} color={colors.text.secondary} />
          </Pressable>
        </Animated.View>
      )}

      {!more && actions.length > 0 && (
        <Animated.View style={[styles.actions, { top: bubbleTop + bubbleHeight + GAP, left: actionsLeft, width: actionsWidth, opacity: pop }]}>
          {actions.map((action, index) => (
            <TouchableOpacity
              key={action.key}
              onPress={() => run(action)}
              style={[styles.action, index > 0 && styles.actionDivider]}
              accessibilityRole="button"
            >
              <Text style={[styles.actionLabel, action.destructive && styles.destructive]}>{action.label}</Text>
              <Feather name={action.icon} size={18} color={action.destructive ? colors.status.error : colors.text.secondary} />
            </TouchableOpacity>
          ))}
        </Animated.View>
      )}

      {more && (
        <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.md }]}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>Wybierz reakcję</Text>
            <TouchableOpacity onPress={() => setMore(false)} accessibilityRole="button" accessibilityLabel="Wróć do paska reakcji">
              <Feather name="x" size={20} color={colors.text.secondary} />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.grid}>
            {[...CHAT_REACTIONS, ...MORE_REACTIONS].map((emoji) => (
              <Pressable
                key={emoji}
                onPress={() => pick(emoji)}
                accessibilityRole="button"
                accessibilityLabel={`Reakcja ${emoji}`}
                style={({ pressed }) => [styles.gridItem, emoji === current && styles.itemCurrent, pressed && styles.itemPressed]}
              >
                <Text style={styles.gridEmoji}>{emoji}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}
    </Modal>
  );
}

/** Kto zareagował — dotknięcie reakcji pod dymkiem; własną reakcję usuwasz jednym dotknięciem (jak w Messengerze). */
export function ChatReactionSheet({ reaction, name, avatar, mine, onRemove, onClose }: {
  reaction: { emoji: string } | null;
  name: string;
  avatar?: React.ReactNode;
  mine: boolean;
  onRemove: () => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const slide = useRef(new Animated.Value(0)).current;
  const open = !!reaction;
  useEffect(() => {
    if (!open) return;
    slide.setValue(0);
    Animated.timing(slide, { toValue: 1, duration: 220, useNativeDriver: true }).start();
  }, [open, slide]);
  if (!reaction) return null;
  const translateY = slide.interpolate({ inputRange: [0, 1], outputRange: [320, 0] });
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Zamknij" />
      <Animated.View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.md, transform: [{ translateY }] }]}>
        <View style={styles.sheetHeader}>
          <Text style={styles.sheetTitle}>Reakcje</Text>
          <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Zamknij">
            <Feather name="x" size={20} color={colors.text.secondary} />
          </TouchableOpacity>
        </View>
        <TouchableOpacity
          disabled={!mine}
          onPress={() => { onClose(); setTimeout(onRemove, AFTER_CLOSE_MS); }}
          style={styles.reactorRow}
          accessibilityRole={mine ? 'button' : undefined}
          accessibilityHint={mine ? 'Usuwa Twoją reakcję' : undefined}
        >
          {avatar ? <View style={styles.reactorAvatar}>{avatar}</View> : null}
          <View style={styles.reactorText}>
            <Text style={styles.reactorName}>{mine ? 'Ty' : name}</Text>
            {mine && <Text style={styles.reactorHint}>Dotknij, aby usunąć</Text>}
          </View>
          <Text style={styles.reactorEmoji}>{reaction.emoji}</Text>
        </TouchableOpacity>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.6)' },
  bubble: { position: 'absolute', overflow: 'hidden' },
  bar: {
    position: 'absolute',
    height: BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    borderRadius: BAR_HEIGHT / 2,
    backgroundColor: colors.background.secondary,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border.default,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 12,
  },
  item: { width: ITEM - 4, height: ITEM - 4, borderRadius: (ITEM - 4) / 2, alignItems: 'center', justifyContent: 'center' },
  itemCurrent: { backgroundColor: colors.background.tertiary },
  itemPressed: { transform: [{ scale: 1.3 }] },
  plus: { backgroundColor: colors.background.tertiary },
  emoji: { fontSize: 26 },
  actions: {
    position: 'absolute',
    paddingVertical: 4,
    borderRadius: 14,
    backgroundColor: colors.background.secondary,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border.default,
    overflow: 'hidden',
  },
  action: { height: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md },
  actionDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border.default },
  actionLabel: { fontSize: typography.fontSizes.md, color: colors.text.primary },
  destructive: { color: colors.status.error },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '55%',
    paddingTop: spacing.md,
    paddingHorizontal: spacing.md,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    backgroundColor: colors.background.secondary,
  },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.sm },
  sheetTitle: { fontSize: typography.fontSizes.md, fontWeight: typography.fontWeights.semibold as any, color: colors.text.primary },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-start', paddingBottom: spacing.sm },
  gridItem: { width: '12.5%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  gridEmoji: { fontSize: 28 },
  reactorRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.sm },
  reactorAvatar: { marginRight: spacing.sm },
  reactorText: { flex: 1 },
  reactorName: { fontSize: typography.fontSizes.md, color: colors.text.primary },
  reactorHint: { fontSize: typography.fontSizes.xs, color: colors.text.tertiary, marginTop: 2 },
  reactorEmoji: { fontSize: 26 },
});
