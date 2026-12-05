import React from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors } from '../theme';

/*
 * „Wstecz” w nagłówku ekranów głównego stosu na iOS 26+ (u359). W react-native-screens 4.16 systemowy przycisk powrotu
 * na iOS 26 przy stuknięciu wyłącza sobie dotyk, a po powrocie na ekran bez przycisku powrotu (lista z zakładek) nie
 * włącza go z powrotem — przy następnym ekranie „Wstecz” nie reaguje (działał tylko raz). Własny przycisk cofa przez
 * nawigację; przesunięcie od lewej krawędzi działa jak dotąd. Starszy iOS i Android — przycisk systemowy.
 */

export const usesStackBackButton = Platform.OS === 'ios' && Number.parseInt(String(Platform.Version), 10) >= 26;

export default function StackBackButton({ tintColor, onPress }: { tintColor?: string; onPress: () => void }) {
  const color = tintColor || colors.text.primary;
  return (
    <TouchableOpacity
      onPress={onPress}
      style={styles.button}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      accessibilityRole="button"
      accessibilityLabel="Wstecz"
    >
      <Feather name="chevron-left" size={24} color={color} />
      <Text style={[styles.label, { color }]}>Wstecz</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: { flexDirection: 'row', alignItems: 'center', paddingRight: 6, minHeight: 36 },
  label: { fontSize: 17, marginLeft: -2 },
});
