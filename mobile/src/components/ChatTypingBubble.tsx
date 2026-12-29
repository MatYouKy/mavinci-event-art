import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { colors, spacing } from '../theme';
import EmployeeAvatar from './EmployeeAvatar';

/*
 * „Pisze…” jak w Messengerze: dymek z trzema skaczącymi kropkami na dole rozmowy, po stronie rozmówcy (z awatarem).
 * Pokazuj go jako ostatni element listy wiadomości, gdy ktoś inny pisze (ten sam sygnał, który dziś daje „pisze…” w nagłówku).
 * W rozmowie grupowej, gdy pisze kilka osób — podpis z imionami pod dymkiem.
 */

function Dot({ delay }: { delay: number }) {
  const value = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(delay),
      Animated.timing(value, { toValue: 1, duration: 280, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(value, { toValue: 0, duration: 280, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      Animated.delay(600 - delay),
    ]));
    loop.start();
    return () => loop.stop();
  }, [delay, value]);
  return (
    <Animated.View
      style={[styles.dot, {
        opacity: value.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }),
        transform: [{ translateY: value.interpolate({ inputRange: [0, 1], outputRange: [0, -4] }) }],
      }]}
    />
  );
}

type Person = { avatar_url?: string | null; avatar_metadata?: any; nickname?: string | null; name?: string | null } | undefined;

export default function ChatTypingBubble({ person, names }: { person: Person; names: string[] }) {
  // Dymek pojawia się płynnie, bez przeskoku listy.
  const appear = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(appear, { toValue: 1, duration: 180, useNativeDriver: true }).start();
  }, [appear]);

  return (
    <Animated.View
      style={[styles.row, { opacity: appear, transform: [{ scale: appear.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }] }]}
      accessibilityLiveRegion="polite"
      accessibilityLabel={names.length ? `${names.join(', ')} ${names.length > 1 ? 'piszą' : 'pisze'}` : 'Rozmówca pisze'}
    >
      <View style={styles.avatarSlot}>
        <EmployeeAvatar avatarUrl={person?.avatar_url} avatarMetadata={person?.avatar_metadata}
          employeeName={person?.nickname || person?.name || 'Pracownik'} size={28} />
      </View>
      <View>
        <View style={styles.bubble}>
          <Dot delay={0} />
          <Dot delay={150} />
          <Dot delay={300} />
        </View>
        {names.length > 1 ? <Text style={styles.names} numberOfLines={1}>{names.join(', ')} piszą…</Text> : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end', paddingVertical: spacing.xs },
  avatarSlot: { width: 32, marginRight: 6 },
  bubble: {
    flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 16, paddingVertical: 14,
    borderRadius: 20, backgroundColor: colors.secondary.burgundyLight,
  },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.text.primary },
  names: { marginTop: 4, fontSize: 12, color: colors.text.tertiary },
});
