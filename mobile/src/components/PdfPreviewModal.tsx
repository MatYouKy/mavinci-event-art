import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { WebView } from 'react-native-webview';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, spacing } from '../theme';

/*
 * Podgląd PDF na cały ekran (załącznik w komunikatorze, checklista, agenda, karta weselna). Pasek z tytułem i „Zamknij” leży
 * pod paskiem stanu i wycięciem ekranu (bezpieczne marginesy), a przycisk ma pole dotyku 44 × 44 pt — dotąd pasek zaczynał się
 * od samej góry ekranu i „X” trafiał pod godzinę i baterię, gdzie nie dało się go nacisnąć.
 */
export default function PdfPreviewModal({
  url,
  title,
  onClose,
  originWhitelist,
}: {
  url: string | null;
  title: string;
  onClose: () => void;
  originWhitelist?: string[];
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={!!url}
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent
      supportedOrientations={['portrait', 'landscape']}
      onRequestClose={onClose}
    >
      <View style={styles.modal}>
        <View style={[styles.header, { paddingTop: insets.top, paddingLeft: Math.max(insets.left, spacing.md), paddingRight: Math.max(insets.right, spacing.xs) }]}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          <TouchableOpacity
            onPress={onClose}
            style={styles.close}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Zamknij podgląd"
          >
            <Feather name="x" size={26} color={colors.text.primary} />
          </TouchableOpacity>
        </View>
        {url ? <WebView source={{ uri: url }} style={styles.viewer} originWhitelist={originWhitelist} startInLoadingState /> : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modal: { flex: 1, backgroundColor: colors.background.primary },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 56,
    backgroundColor: colors.background.secondary,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.default,
  },
  title: {
    flex: 1,
    fontFamily: 'MBFAtom',
    textTransform: 'uppercase',
    fontSize: 15,
    fontWeight: '400',
    color: colors.text.primary,
  },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  viewer: { flex: 1 },
});
