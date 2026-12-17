import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Image, KeyboardAvoidingView, Modal, PanResponder, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
  useWindowDimensions,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors, spacing, borderRadius, typography } from '../../theme';
import {
  SOCIAL_STORY_TEXT_BACKGROUNDS, SOCIAL_STORY_TEXT_COLORS, SOCIAL_STORY_TEXT_FONTS, SOCIAL_STORY_TEXT_LIMITS, newSocialStoryText,
  socialStoryTextContrast, type SocialCrop, type SocialStoryText, type SocialStoryTextBackground, type SocialStoryTextFont,
} from '../../lib/socialShared';

/*
 * Napisy na relacji (u508) — edytor na telefonie: klatki relacji (okładka i kolejne zdjęcia), napis przeciągany palcem
 * w dowolne miejsce grafiki 9:16, tekst, kolor, tło (pasek w kolorze napisu albo cień), font tytułu albo podpisu i wielkość.
 * Podgląd: zdjęcie w kadrze, warstwa szablonu z serwera (logo, tytuł, przyciemnienia — jak podgląd na Macu) i napisy
 * narysowane w aplikacji (font przybliżony). Grafikę z napisami w foncie marki generuje serwer po zapisie posta — tak samo
 * jak w CRM i na Macu. Jedno okno (bez okien zagnieżdżonych — iOS); rodzic montuje je tylko na czas edycji (kopia napisów
 * przy otwarciu — „Anuluj” nic nie zmienia).
 */

export type StoryTextFrame = {
  key: string;
  label: string;
  /** Zdjęcie w kadrze 9:16 (wersja robocza; brak kadru — wypełnienie środkiem); `null` — brak zdjęcia. */
  photo: { uri: string; crop: SocialCrop | null } | null;
  /** Warstwa szablonu (PNG, `data:` URI) — wczytywana przez rodzica; `undefined` — jeszcze się wczytuje. */
  overlay: string | null | undefined;
  texts: SocialStoryText[];
  /** Wideo trafia do relacji bez obróbki — bez napisów. */
  video: boolean;
};

const ROUND = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000;

/** Pierwsza klatka do edycji: wskazana albo pierwsza bez wideo. */
const startFrame = (frames: StoryTextFrame[], wanted: number) => (frames[wanted] && !frames[wanted].video
  ? wanted : Math.max(0, frames.findIndex((frame) => !frame.video)));

export default function SocialStoryTextsModal({ frames, initialFrame = 0, onClose, onDone }: {
  frames: StoryTextFrame[];
  initialFrame?: number;
  onClose: () => void;
  /** Napisy każdej klatki (kolejność jak `frames`). */
  onDone: (texts: SocialStoryText[][]) => void;
}) {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const [texts, setTexts] = useState<SocialStoryText[][]>(() => frames.map((frame) => frame.texts.map((item) => ({ ...item }))));
  const [frameIndex, setFrameIndex] = useState(() => startFrame(frames, initialFrame));
  const [selected, setSelected] = useState<string | null>(() => frames[startFrame(frames, initialFrame)]?.texts[0]?.id || null);
  /** Przeciąganie napisu — przewijanie okna wyłączone. */
  const [dragging, setDragging] = useState(false);
  /** Prostokąty napisów względem ich pola (z układu; pole: 88% szerokości, środek w punkcie napisu) — trafienie palcem w cały napis. */
  const rects = useRef(new Map<string, { x: number; y: number; width: number; height: number }>());

  // Podgląd 9:16 mieszczący się nad panelem edycji.
  const W = Math.floor(Math.min(screenWidth - spacing.md * 2, (screenHeight * 0.46 * 9) / 16));
  const H = Math.round((W * 16) / 9);
  const k = W / 1080;
  const frame = frames[frameIndex];
  const current = texts[frameIndex] || [];
  const active = current.find((item) => item.id === selected) || null;

  const update = (id: string, patch: Partial<SocialStoryText>) => {
    setTexts((all) => all.map((list, index) => (index === frameIndex ? list.map((item) => (item.id === id ? { ...item, ...patch } : item)) : list)));
  };
  const add = () => {
    if (current.length >= SOCIAL_STORY_TEXT_LIMITS.count) return;
    const item = newSocialStoryText(current);
    setTexts((all) => all.map((list, index) => (index === frameIndex ? [...list, item] : list)));
    setSelected(item.id);
  };
  const remove = (id: string) => {
    const next = current.filter((item) => item.id !== id);
    setTexts((all) => all.map((list, index) => (index === frameIndex ? next : list)));
    setSelected(next[next.length - 1]?.id || null);
  };

  // Przeciąganie: napis pod palcem (prostokąt napisu z zapasem 12 pt, inaczej najbliższy środek do 48 pt), położenie =
  // start + przesunięcie palca.
  const drag = useRef<{ id: string; x: number; y: number } | null>(null);
  const state = useRef({ current, W, H, frameIndex });
  state.current = { current, W, H, frameIndex };
  const pan = useMemo(() => {
    const stop = () => { drag.current = null; setDragging(false); };
    return PanResponder.create({
      onStartShouldSetPanResponder: (event) => {
        const { current: list, W: width, H: height, frameIndex: index } = state.current;
        const { locationX, locationY } = event.nativeEvent;
        let hit: SocialStoryText | null = null;
        let nearest = 48;
        for (const item of list) {
          const rect = rects.current.get(`${index}:${item.id}`);
          const left = item.x * width - width * 0.44 + (rect?.x || 0);
          const top = item.y * height - height / 2 + (rect?.y || 0);
          const inside = rect && locationX >= left - 12 && locationX <= left + rect.width + 12
            && locationY >= top - 12 && locationY <= top + rect.height + 12;
          const distance = inside ? 0 : Math.hypot(item.x * width - locationX, item.y * height - locationY);
          if (distance <= nearest) { hit = item; nearest = distance; }
        }
        if (!hit) return false;
        drag.current = { id: hit.id, x: hit.x, y: hit.y };
        return true;
      },
      onPanResponderGrant: () => {
        if (!drag.current) return;
        setSelected(drag.current.id);
        setDragging(true);
      },
      onPanResponderMove: (_, gesture) => {
        const start = drag.current;
        if (!start) return;
        const { W: width, H: height, frameIndex: index } = state.current;
        const x = ROUND(start.x + gesture.dx / width);
        const y = ROUND(start.y + gesture.dy / height);
        setTexts((all) => all.map((list, position) => (position === index ? list.map((item) => (item.id === start.id ? { ...item, x, y } : item)) : list)));
      },
      onPanResponderRelease: stop,
      onPanResponderTerminate: stop,
      onPanResponderReject: stop,
      onPanResponderTerminationRequest: () => false,
    });
  }, []);

  const photo = frame?.photo || null;
  const crop = photo?.crop || null;
  const photoWidth = crop ? W / Math.max(crop.w, 0.01) : W;
  const photoHeight = crop ? H / Math.max(crop.h, 0.01) : H;

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={[styles.container, { paddingTop: Platform.OS === 'ios' ? 50 : spacing.md }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} hitSlop={8} accessibilityRole="button"><Text style={styles.cancel}>Anuluj</Text></TouchableOpacity>
          <Text style={styles.title}>Napisy na relacji</Text>
          <TouchableOpacity onPress={() => onDone(texts)} hitSlop={8} accessibilityRole="button"><Text style={styles.done}>Gotowe</Text></TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={{ paddingBottom: spacing.xxl, gap: spacing.sm }} keyboardShouldPersistTaps="handled" scrollEnabled={!dragging}>
          {frames.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bar} contentContainerStyle={styles.chips}>
              {frames.map((item, index) => {
                const on = index === frameIndex;
                const count = texts[index]?.length || 0;
                return (
                  <TouchableOpacity key={item.key} disabled={item.video} style={[styles.chip, on && styles.chipActive, item.video && { opacity: 0.4 }]}
                    accessibilityRole="button" accessibilityState={{ selected: on, disabled: item.video }}
                    onPress={() => { setFrameIndex(index); setSelected(texts[index]?.[0]?.id || null); }}>
                    <Text style={[styles.chipText, on && styles.chipTextActive]}>{item.label}{item.video ? ' · wideo' : count ? ` · ${count}` : ''}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}

          <View style={[styles.frame, { width: W, height: H }]} {...pan.panHandlers}>
            {/* Warstwy podglądu bez dotyku — palec trafia w ramkę (położenie liczone względem niej). */}
            <View style={StyleSheet.absoluteFill} pointerEvents="none">
              {photo ? (
                <Image source={{ uri: photo.uri }} resizeMode={crop ? 'stretch' : 'cover'}
                  style={crop
                    ? { position: 'absolute', width: photoWidth, height: photoHeight, left: -crop.x * photoWidth, top: -crop.y * photoHeight }
                    : StyleSheet.absoluteFill} />
              ) : null}
              {frame?.overlay ? <Image source={{ uri: frame.overlay }} resizeMode="stretch" style={StyleSheet.absoluteFill} /> : null}
              {frame && frame.overlay === undefined && <ActivityIndicator color={colors.primary.gold} style={styles.loading} />}
              {current.map((item) => {
                const size = item.size * k;
                const box = item.background === 'box';
                const look = item.font === 'caption' ? styles.caption : styles.heading;
                const left = item.x * W - W * 0.44;
                const top = item.y * H - H / 2;
                return (
                  <View key={item.id} style={[styles.note, { left, top, width: W * 0.88, height: H }]}>
                    <View style={[styles.box, selected === item.id && styles.boxActive]}
                      onLayout={(event) => {
                        const layout = event.nativeEvent.layout;
                        rects.current.set(`${frameIndex}:${item.id}`, { x: layout.x, y: layout.y, width: layout.width, height: layout.height });
                      }}>
                    <Text style={[look, {
                      fontSize: size, lineHeight: size * 1.24, color: box ? socialStoryTextContrast(item.color) : item.color,
                      ...(box ? {
                        backgroundColor: item.color, paddingHorizontal: size * 0.32, paddingVertical: size * 0.1, borderRadius: size * 0.22, overflow: 'hidden' as const,
                      } : {}),
                      ...(item.background === 'shadow' ? {
                        textShadowColor: 'rgba(0,0,0,0.65)', textShadowOffset: { width: 0, height: size * 0.04 }, textShadowRadius: size * 0.22,
                      } : {}),
                    }]}>{item.text}</Text>
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
          <Text style={[styles.muted, { textAlign: 'center' }]}>Przeciągnij napis palcem. Font marki — na grafice po zapisie.</Text>

          <View style={styles.row}>
            {current.map((item, index) => (
              <TouchableOpacity key={item.id} style={[styles.chip, selected === item.id && styles.chipActive]} onPress={() => setSelected(item.id)}
                accessibilityRole="button" accessibilityState={{ selected: selected === item.id }}>
                <Text style={[styles.chipText, selected === item.id && styles.chipTextActive]} numberOfLines={1}>{index + 1}. {item.text.split('\n')[0]}</Text>
              </TouchableOpacity>
            ))}
            {current.length < SOCIAL_STORY_TEXT_LIMITS.count && frame && !frame.video && (
              <TouchableOpacity style={[styles.chip, styles.add]} onPress={add} accessibilityRole="button">
                <Feather name="plus" size={14} color={colors.primary.gold} /><Text style={styles.chipTextActive}>Dodaj napis</Text>
              </TouchableOpacity>
            )}
          </View>

          {active && (
            <View style={styles.panel}>
              <TextInput style={styles.input} value={active.text} multiline maxLength={SOCIAL_STORY_TEXT_LIMITS.length} placeholder="Napis"
                placeholderTextColor={colors.text.tertiary} onChangeText={(value) => update(active.id, { text: value })} />
              <View style={styles.row}>
                {SOCIAL_STORY_TEXT_COLORS.map((color) => (
                  <TouchableOpacity key={color} onPress={() => update(active.id, { color })} accessibilityRole="button" accessibilityLabel={`Kolor ${color}`}
                    style={[styles.swatch, { backgroundColor: color }, active.color === color && styles.swatchActive]} />
                ))}
              </View>
              <View style={styles.row}>
                {(Object.keys(SOCIAL_STORY_TEXT_BACKGROUNDS) as SocialStoryTextBackground[]).map((value) => (
                  <TouchableOpacity key={value} style={[styles.chip, active.background === value && styles.chipActive]} onPress={() => update(active.id, { background: value })}>
                    <Text style={[styles.chipText, active.background === value && styles.chipTextActive]}>{SOCIAL_STORY_TEXT_BACKGROUNDS[value]}</Text>
                  </TouchableOpacity>
                ))}
                {(Object.keys(SOCIAL_STORY_TEXT_FONTS) as SocialStoryTextFont[]).map((value) => (
                  <TouchableOpacity key={value} style={[styles.chip, active.font === value && styles.chipActive]} onPress={() => update(active.id, { font: value })}>
                    <Text style={[styles.chipText, active.font === value && styles.chipTextActive]}>{SOCIAL_STORY_TEXT_FONTS[value]}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={[styles.row, { alignItems: 'center' }]}>
                <TouchableOpacity style={styles.chip} disabled={active.size <= SOCIAL_STORY_TEXT_LIMITS.minSize} accessibilityLabel="Mniejszy napis"
                  onPress={() => update(active.id, { size: Math.max(SOCIAL_STORY_TEXT_LIMITS.minSize, active.size - SOCIAL_STORY_TEXT_LIMITS.step) })}>
                  <Text style={styles.chipText}>A−</Text>
                </TouchableOpacity>
                <Text style={styles.muted}>{active.size}</Text>
                <TouchableOpacity style={styles.chip} disabled={active.size >= SOCIAL_STORY_TEXT_LIMITS.maxSize} accessibilityLabel="Większy napis"
                  onPress={() => update(active.id, { size: Math.min(SOCIAL_STORY_TEXT_LIMITS.maxSize, active.size + SOCIAL_STORY_TEXT_LIMITS.step) })}>
                  <Text style={styles.chipText}>A+</Text>
                </TouchableOpacity>
                <View style={{ flex: 1 }} />
                <TouchableOpacity style={styles.link} onPress={() => remove(active.id)} accessibilityRole="button">
                  <Feather name="trash-2" size={16} color={colors.status.error} /><Text style={[styles.chipText, { color: colors.status.error }]}>Usuń napis</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background.primary },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  title: { color: colors.text.primary, fontSize: typography.fontSizes.lg, fontWeight: typography.fontWeights.medium },
  cancel: { color: colors.text.secondary, fontSize: typography.fontSizes.md },
  done: { color: colors.primary.gold, fontSize: typography.fontSizes.md, fontWeight: typography.fontWeights.semibold },
  muted: { color: colors.text.tertiary, fontSize: typography.fontSizes.xs },
  bar: { flexGrow: 0, flexShrink: 0 },
  chips: { gap: spacing.xs, paddingHorizontal: spacing.md },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: spacing.md },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: colors.border.hover, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, maxWidth: 220 },
  chipActive: { borderColor: colors.primary.gold, backgroundColor: 'rgba(211,187,115,0.18)' },
  chipText: { color: colors.text.secondary, fontSize: typography.fontSizes.xs },
  chipTextActive: { color: colors.primary.gold, fontSize: typography.fontSizes.xs },
  add: { borderStyle: 'dashed', borderColor: colors.primary.gold },
  frame: { alignSelf: 'center', overflow: 'hidden', borderRadius: borderRadius.md, backgroundColor: '#000' },
  loading: { position: 'absolute', top: 10, right: 10 },
  note: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  // Ramka zaznaczenia zawsze zajmuje miejsce (przezroczysta) — zaznaczenie nie przesuwa napisu.
  box: { padding: 2, borderWidth: 1, borderColor: 'transparent', borderRadius: 4, maxWidth: '100%' },
  boxActive: { borderColor: colors.primary.gold, borderStyle: 'dashed' },
  heading: { fontWeight: '700', textAlign: 'center' },
  caption: { fontWeight: '400', textAlign: 'center' },
  panel: { gap: spacing.sm },
  input: { marginHorizontal: spacing.md, borderWidth: 1, borderColor: colors.border.hover, borderRadius: borderRadius.md, padding: spacing.sm, color: colors.text.primary, backgroundColor: colors.background.tertiary, fontSize: typography.fontSizes.sm, minHeight: 64, textAlignVertical: 'top' },
  swatch: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)' },
  swatchActive: { borderWidth: 3, borderColor: colors.primary.gold },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: spacing.xs },
});
