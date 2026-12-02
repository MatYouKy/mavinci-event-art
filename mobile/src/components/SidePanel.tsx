import React, { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  Easing,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import BrandHeading from './BrandHeading';
import { colors, spacing, typography, borderRadius } from '../theme';

/*
 * Panel wysuwany z lewej (jak w Edison Mail) — skrzynki poczty, filtry listy sprzętu. Bez dodatkowych bibliotek (Modal,
 * Animated, PanResponder — działa w aktualizacji OTA). Zamyka się tłem, krzyżykiem, przesunięciem panelu w lewo
 * i przyciskiem Wstecz (Android). `scrollEnabled={false}` — na czas przeciągania wiersza w panelu. `PanelSection` i `PanelRow` —
 * nagłówek sekcji i wiersz listy panelu (wybrany — złote tło, liczba w plakietce).
 */

/** Liczba na plakietce (powyżej 99 — „99+”). */
export const panelCountLabel = (count: number) => (count > 99 ? '99+' : String(count));

export function PanelSection({ title, action, onAction }: { title: string; action?: string | null; onAction?: () => void }) {
  return (
    <View style={styles.sectionHeader}>
      <BrandHeading style={styles.sectionTitle}>{title}</BrandHeading>
      {action && onAction ? (
        <TouchableOpacity onPress={onAction} hitSlop={8} accessibilityRole="button">
          <Text style={styles.sectionAction}>{action}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

type RowProps = {
  leading?: ReactNode;
  label: string;
  detail?: string | null;
  count?: number;
  selected?: boolean;
  /** Ikona tuż za nazwą (np. przekreślony dzwonek skrzynki wyciszonej). */
  mark?: ReactNode;
  /** Wcięcie (poziom drzewa, od 0). */
  depth?: number;
  onPress?: () => void;
  trailing?: ReactNode;
  accessibilityLabel?: string;
};

export function PanelRow({ leading, label, detail, count = 0, selected = false, mark, depth = 0, onPress, trailing, accessibilityLabel }: RowProps) {
  const body = (
    <>
      {leading}
      <View style={styles.rowText}>
        <View style={styles.rowTitleLine}>
          <Text style={[styles.rowLabel, selected && styles.rowLabelSelected]} numberOfLines={1}>{label}</Text>
          {mark}
        </View>
        {detail ? <Text style={styles.rowDetail} numberOfLines={1}>{detail}</Text> : null}
      </View>
      {count > 0 ? <Text style={[styles.count, selected && styles.countSelected]}>{panelCountLabel(count)}</Text> : null}
      {trailing}
    </>
  );
  const style = [styles.row, depth > 0 && { paddingLeft: spacing.sm + depth * 20 }, selected && styles.rowSelected];
  if (!onPress) return <View style={style}>{body}</View>;
  return (
    <TouchableOpacity
      style={style}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={accessibilityLabel}
    >
      {body}
    </TouchableOpacity>
  );
}

/** Ikona wiersza panelu (folder, ustawienia) w polu szerokości znaczka. */
export function PanelIcon({ name, active = false }: { name: React.ComponentProps<typeof Feather>['name']; active?: boolean }) {
  return (
    <View style={styles.icon}>
      <Feather name={name} size={18} color={active ? colors.primary.gold : colors.text.secondary} />
    </View>
  );
}

type Props = {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** Etykieta dla czytnika ekranu (np. „panel skrzynek”). */
  label?: string;
  scrollEnabled?: boolean;
  /** Przycisk albo pasek przyklejony pod listą (np. „Pokaż wyniki”). */
  footer?: ReactNode;
};

export default function SidePanel({ visible, onClose, title, children, label, scrollEnabled = true, footer }: Props) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const panelWidth = Math.min(340, Math.round(width * 0.84));
  const progress = useRef(new Animated.Value(0)).current;
  const drag = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(visible);
  const latest = useRef({ onClose, scrollEnabled, mounted });
  latest.current = { onClose, scrollEnabled, mounted };
  const closeLabel = `Zamknij ${label || 'panel'}`;

  // Zamknięcie: panel chowa się w lewo, potem znika okno.
  useEffect(() => {
    if (visible) {
      setMounted(true);
      return;
    }
    if (!latest.current.mounted) return;
    Animated.timing(progress, { toValue: 0, duration: 180, easing: Easing.in(Easing.cubic), useNativeDriver: true })
      .start(({ finished }) => { if (finished) setMounted(false); });
  }, [visible, progress]);

  // Otwarcie dopiero po zamontowaniu okna (animacja na widoku, który już istnieje).
  useEffect(() => {
    if (!visible || !mounted) return;
    drag.setValue(0);
    Animated.timing(progress, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [visible, mounted, progress, drag]);

  // Przesunięcie panelu w lewo zamyka go.
  const pan = useMemo(() => {
    const settle = () => Animated.spring(drag, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) =>
        latest.current.scrollEnabled && gesture.dx < -12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
      onPanResponderMove: (_, gesture) => drag.setValue(Math.min(0, gesture.dx)),
      onPanResponderRelease: (_, gesture) => {
        if (gesture.dx < -panelWidth * 0.3 || gesture.vx < -0.5) latest.current.onClose();
        else settle();
      },
      onPanResponderTerminate: settle,
    });
  }, [drag, panelWidth]);

  const translateX = Animated.add(
    progress.interpolate({ inputRange: [0, 1], outputRange: [-panelWidth, 0] }),
    drag.interpolate({ inputRange: [-panelWidth, 0], outputRange: [-panelWidth, 0], extrapolate: 'clamp' }),
  );

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View style={StyleSheet.absoluteFill}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: progress }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel={closeLabel} />
        </Animated.View>
        <Animated.View
          {...pan.panHandlers}
          style={[styles.panel, { width: panelWidth, paddingTop: insets.top + spacing.sm, transform: [{ translateX }] }]}
          accessibilityViewIsModal
        >
          <View style={styles.header}>
            <BrandHeading style={styles.title} numberOfLines={1}>{title}</BrandHeading>
            <TouchableOpacity onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel={closeLabel} style={styles.close}>
              <Feather name="x" size={20} color={colors.text.secondary} />
            </TouchableOpacity>
          </View>
          <ScrollView
            scrollEnabled={scrollEnabled}
            contentContainerStyle={[styles.content, { paddingBottom: (footer ? spacing.md : insets.bottom + spacing.lg) }]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
          {footer ? <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.sm }]}>{footer}</View> : null}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(0,0,0,0.55)' },
  panel: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.background.secondary,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: colors.border.default,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 4, height: 0 },
    elevation: 12,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  title: { flexShrink: 1, fontFamily: typography.fontFamilies.heading, fontSize: typography.fontSizes.lg, color: colors.text.primary },
  close: { padding: 4 },
  content: { paddingHorizontal: spacing.sm },
  footer: {
    paddingHorizontal: spacing.md, paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border.default,
  },
  sectionHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.sm, paddingTop: spacing.md, paddingBottom: spacing.xs,
  },
  sectionTitle: { fontFamily: typography.fontFamilies.heading, fontSize: typography.fontSizes.xs, color: colors.text.tertiary },
  sectionAction: { fontSize: typography.fontSizes.sm, color: colors.primary.gold, fontWeight: typography.fontWeights.semibold },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48,
    paddingHorizontal: spacing.sm, paddingVertical: 8, borderRadius: borderRadius.md,
  },
  rowSelected: { backgroundColor: colors.primary.gold + '1A' },
  rowText: { flex: 1, minWidth: 0 },
  rowTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowLabel: { flexShrink: 1, fontSize: typography.fontSizes.md, color: colors.text.primary },
  rowLabelSelected: { color: colors.primary.gold, fontWeight: typography.fontWeights.semibold },
  rowDetail: { fontSize: typography.fontSizes.xs, color: colors.text.tertiary, marginTop: 1 },
  count: {
    minWidth: 24, textAlign: 'center', overflow: 'hidden',
    fontSize: typography.fontSizes.xs, fontWeight: typography.fontWeights.semibold, color: colors.primary.gold,
    backgroundColor: colors.primary.gold + '26', borderRadius: 10, paddingHorizontal: 7, paddingVertical: 2,
  },
  countSelected: { color: colors.background.primary, backgroundColor: colors.primary.gold },
  icon: { width: 34, alignItems: 'center', justifyContent: 'center' },
});
