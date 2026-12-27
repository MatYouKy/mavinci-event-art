import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { Feather } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { colors, spacing, borderRadius, typography } from '../theme';
import { whiteboardEmbedUrl } from '../lib/whiteboardsApi';

/*
 * Tablica na pełnym ekranie (u562): strona CRM `/tablica/<id>` w WebView — rysikiem (Apple Pencil), palcem i klawiaturą,
 * na żywo razem z komputerami i Makiem. Zmiany zapisują się same; „Zamknij” wraca do listy tablic.
 */
export default function WhiteboardScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const id = String(route.params?.id || '');
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState('');

  const open = useCallback(() => {
    setError('');
    setUrl(null);
    whiteboardEmbedUrl(id).then(setUrl).catch((cause: Error) => setError(cause.message));
  }, [id]);

  useEffect(() => { open(); }, [open]);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <View style={styles.bar}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.close} accessibilityLabel="Zamknij tablicę">
          <Feather name="x" size={20} color={colors.text.primary} />
          <Text style={styles.closeText}>Zamknij</Text>
        </TouchableOpacity>
        <Text style={styles.title} numberOfLines={1}>{route.params?.title || 'Tablica'}</Text>
      </View>
      {error ? (
        <View style={styles.center}>
          <Text style={styles.error}>{error}</Text>
          <TouchableOpacity onPress={open} style={styles.retry}><Text style={styles.retryText}>Spróbuj ponownie</Text></TouchableOpacity>
        </View>
      ) : !url ? (
        <View style={styles.center}><ActivityIndicator color={colors.primary.gold} /><Text style={styles.hint}>Otwieram tablicę…</Text></View>
      ) : (
        <WebView
          source={{ uri: url }}
          style={styles.web}
          originWhitelist={['https://*', 'http://*']}
          bounces={false}
          scrollEnabled={false}
          overScrollMode="never"
          allowsBackForwardNavigationGestures={false}
          keyboardDisplayRequiresUserAction={false}
          setSupportMultipleWindows={false}
          javaScriptEnabled
          domStorageEnabled
          startInLoadingState
          renderLoading={() => <View style={styles.center}><ActivityIndicator color={colors.primary.gold} /></View>}
          onError={() => setError('Brak połączenia z tablicą. Sprawdź internet i spróbuj ponownie.')}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#121212' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, backgroundColor: colors.background.secondary },
  close: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: spacing.sm, borderRadius: borderRadius.md, backgroundColor: colors.background.tertiary },
  closeText: { color: colors.text.primary, fontSize: typography.fontSizes.sm },
  title: { flex: 1, color: colors.text.primary, fontSize: typography.fontSizes.md },
  web: { flex: 1, backgroundColor: '#121212' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.lg },
  hint: { color: colors.text.secondary },
  error: { color: colors.text.primary, textAlign: 'center' },
  retry: { paddingVertical: spacing.sm, paddingHorizontal: spacing.lg, borderRadius: borderRadius.md, backgroundColor: colors.primary.gold },
  retryText: { color: '#1c1f33' },
});
