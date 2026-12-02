import React, { useEffect, useState, type ReactNode } from 'react';
import { Image, Modal, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View, type LayoutChangeEvent } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import ZoomableImage from './ZoomableImage';
import { colors, spacing } from '../../theme';

// Podgląd zawsze na czarnym tle — jasne elementy niezależnie od motywu CRM (także „Jasny”).
const LIGHT = '#ffffff';
const DIM = 'rgba(255, 255, 255, 0.6)';

/*
 * Podgląd zdjęć na całym ekranie: powiększanie (dwa palce, dwukrotne stuknięcie), przesuwanie powiększonego zdjęcia,
 * przewijanie galerii (gest w bok, strzałki, miniatury), licznik „2 / 5” i podpis. `footer` — czynności dla bieżącego zdjęcia
 * (np. „Ustaw jako główne”, „Usuń” w galerii sprzętu). Zdjęcie ma dokładnie rozmiar miejsca między nagłówkiem a miniaturami
 * (mierzonego `onLayout`) i jest w nim przycięte — powiększone nie zasłania przycisku zamknięcia ani miniatur.
 */

export type ViewerImage = { uri: string; title?: string };

type Props = {
  images: ViewerImage[];
  /** Otwarte zdjęcie; `null` — podgląd zamknięty. */
  index: number | null;
  onClose: () => void;
  onIndexChange?: (index: number) => void;
  footer?: (index: number) => ReactNode;
  /** Okno ładowania i komunikat ekranu — w podglądzie, bo okno podglądu zakrywa ekran. */
  overlay?: ReactNode;
};

export default function ImageGalleryViewer({ images, index, onClose, onIndexChange, footer, overlay }: Props) {
  const insets = useSafeAreaInsets();
  const [current, setCurrent] = useState(index ?? 0);
  const [zoomed, setZoomed] = useState(false);
  // Miejsce na zdjęcie (między nagłówkiem a podpowiedzią) — zmierzone, także po obrocie ekranu.
  const [stage, setStage] = useState<{ width: number; height: number } | null>(null);

  useEffect(() => {
    if (index == null) {
      setZoomed(false);
      return;
    }
    setCurrent(Math.min(Math.max(index, 0), Math.max(images.length - 1, 0)));
  }, [index, images.length]);

  const visible = index != null && images.length > 0;
  const go = (next: number) => {
    if (next < 0 || next >= images.length) return;
    setCurrent(next);
    setZoomed(false);
    onIndexChange?.(next);
  };
  const image = images[Math.min(current, images.length - 1)];
  const extra = footer && visible ? footer(current) : null;
  const measureStage = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    const next = { width: Math.round(width), height: Math.round(height) };
    if (next.width > 0 && next.height > 0) {
      setStage((known) => (known && known.width === next.width && known.height === next.height ? known : next));
    }
  };

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
      <StatusBar barStyle="light-content" />
      <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.header}>
          <View style={styles.flex}>
            <Text style={styles.title} numberOfLines={1}>{image?.title || 'Zdjęcie'}</Text>
            {images.length > 1 ? <Text style={styles.counter}>{current + 1} / {images.length}</Text> : null}
          </View>
          <TouchableOpacity onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel="Zamknij podgląd">
            <Feather name="x" size={26} color={LIGHT} />
          </TouchableOpacity>
        </View>

        <View style={styles.stage} onLayout={measureStage}>
          {image && stage ? (
            <ZoomableImage
              key={`${current}-${image.uri}`}
              uri={image.uri}
              width={stage.width}
              height={stage.height}
              onSwipe={images.length > 1 ? (direction) => go(current + direction) : undefined}
              onZoomChange={setZoomed}
            />
          ) : null}
          {images.length > 1 && !zoomed ? (
            <>
              {current > 0 ? (
                <TouchableOpacity style={[styles.arrow, styles.arrowLeft]} onPress={() => go(current - 1)} accessibilityLabel="Poprzednie zdjęcie">
                  <Feather name="chevron-left" size={26} color={LIGHT} />
                </TouchableOpacity>
              ) : null}
              {current < images.length - 1 ? (
                <TouchableOpacity style={[styles.arrow, styles.arrowRight]} onPress={() => go(current + 1)} accessibilityLabel="Następne zdjęcie">
                  <Feather name="chevron-right" size={26} color={LIGHT} />
                </TouchableOpacity>
              ) : null}
            </>
          ) : null}
        </View>

        <View style={styles.hintBox}>
          <Text style={styles.hint} numberOfLines={2}>
            {zoomed ? 'Przesuń palcem, aby obejrzeć szczegóły · stuknij dwukrotnie, aby wrócić' : 'Rozsuń dwa palce albo stuknij dwukrotnie, aby powiększyć'}
          </Text>
        </View>
        {extra ? <View style={styles.footer}>{extra}</View> : null}
        {images.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.stripBar} contentContainerStyle={styles.strip}>
            {images.map((item, position) => (
              <TouchableOpacity
                key={`${position}-${item.uri}`}
                onPress={() => go(position)}
                style={[styles.thumb, position === current && styles.thumbActive]}
                accessibilityLabel={`Zdjęcie ${position + 1}`}
              >
                <Image source={{ uri: item.uri }} style={styles.thumbImage} />
              </TouchableOpacity>
            ))}
          </ScrollView>
        ) : null}
      </View>
      {overlay}
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  flex: { flex: 1 },
  // Nagłówek nad zdjęciem (zamknięcie zawsze dostępne).
  header: { height: 64, flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.md, gap: spacing.sm, zIndex: 2, elevation: 2 },
  title: { color: LIGHT, fontSize: 15, fontWeight: '600' },
  counter: { color: DIM, fontSize: 12, marginTop: 2 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  stage: { flex: 1, justifyContent: 'center', overflow: 'hidden' },
  arrow: {
    position: 'absolute', top: '50%', marginTop: -24, width: 48, height: 48, borderRadius: 24, alignItems: 'center',
    justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)',
  },
  arrowLeft: { left: spacing.sm },
  arrowRight: { right: spacing.sm },
  // Stała wysokość podpowiedzi — zmiana tekstu przy powiększeniu nie zmienia miejsca na zdjęcie.
  hintBox: { height: 40, justifyContent: 'center', paddingHorizontal: spacing.md, flexShrink: 0 },
  hint: { color: DIM, fontSize: 11, lineHeight: 15, textAlign: 'center' },
  footer: { flexDirection: 'row', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingBottom: spacing.sm, flexShrink: 0 },
  // Pasek miniatur ma tylko swoją wysokość (przewijana lista w poziomie domyślnie rozciąga się i ściskała zdjęcie).
  stripBar: { flexGrow: 0, flexShrink: 0 },
  strip: { gap: 8, paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  thumb: { width: 56, height: 56, borderRadius: 8, overflow: 'hidden', borderWidth: 2, borderColor: 'transparent', opacity: 0.6 },
  thumbActive: { borderColor: colors.primary.gold, opacity: 1 },
  thumbImage: { width: '100%', height: '100%' },
});
