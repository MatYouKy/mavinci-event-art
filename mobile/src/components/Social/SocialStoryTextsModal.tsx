import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Image, KeyboardAvoidingView, Modal, PanResponder, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
  useWindowDimensions,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors, spacing, borderRadius, typography } from '../../theme';
import {
  SOCIAL_GRAPHIC_STYLES, SOCIAL_GRAPHIC_STYLE_LIST, SOCIAL_LIMITS, SOCIAL_STORY_TEXT_BACKGROUNDS, SOCIAL_STORY_TEXT_COLORS, SOCIAL_STORY_TEXT_FONTS,
  SOCIAL_STORY_TEXT_LIMITS, newSocialStoryLogo, newSocialStoryText, socialStoryTextContrast, type SocialCrop, type SocialGraphicStyle,
  type SocialStoryLogoOption, type SocialStoryText, type SocialStoryTextBackground, type SocialStoryTextFont,
} from '../../lib/socialShared';
import { socialOverlay, type SocialFrameComposition, type SocialLayoutOption, type SocialOverlayRequest } from '../../lib/socialApi';

/*
 * Napisy na relacji (u508) — edytor na telefonie: klatki relacji (okładka i kolejne zdjęcia), napis przeciągany palcem
 * w dowolne miejsce grafiki 9:16, tekst, kolor, tło (pasek w kolorze napisu, cień albo gradient w kolorze marki — u509), font
 * tytułu albo podpisu, wielkość; logo z księgi znaku (u509). Podgląd: zdjęcie w kadrze i warstwa z serwera (ten sam HTML
 * i Chromium co grafika) — z napisami w foncie z księgi znaku (u509), wczytywana chwilę po zmianie; w trakcie przeciągania
 * i pisania — napisy narysowane w aplikacji (font przybliżony). Kolejne klatki (u510): kompozycja „Jak okładka” albo „Własna”
 * — styl, układ z jednym zdjęciem i teksty klatki. Jedno okno (bez okien zagnieżdżonych — iOS); rodzic montuje je tylko
 * na czas edycji (kopia przy otwarciu — „Anuluj” nic nie zmienia).
 */

export type StoryTextFrame = {
  key: string;
  label: string;
  /** Zdjęcie w kadrze 9:16 (wersja robocza; brak kadru — wypełnienie środkiem); `null` — brak zdjęcia. */
  photo: { uri: string; crop: SocialCrop | null } | null;
  /** Warstwa szablonu z serwera (styl, tytuł, podpis, układ) — bez napisów; `null` — podgląd bez warstwy. */
  overlay: Omit<SocialOverlayRequest, 'texts' | 'thumb'> | null;
  texts: SocialStoryText[];
  /** Wideo trafia do relacji bez obróbki — bez napisów. */
  video: boolean;
  /** Kolejna klatka (u510): własna kompozycja (`null` — styl okładki); okładka — `undefined` (kompozycja na karcie posta). */
  composition?: SocialFrameComposition | null;
};

/** Wynik edycji: napisy i kompozycje klatek (kolejność jak `frames`; okładka — `undefined`). */
export type StoryFramesResult = { texts: SocialStoryText[][]; compositions: Array<SocialFrameComposition | null | undefined> };

/** Prostokąt miejsca zdjęcia 0 w układzie (format 9:16) — podgląd zdjęcia w układzie klatki. */
function layoutPhotoRect(definition: Record<string, unknown> | null | undefined): { x: number; y: number; w: number; h: number } | null {
  const elements = definition && Array.isArray(definition.elements) ? (definition.elements as Array<Record<string, unknown>>) : [];
  const photo = elements.find((item) => item.type === 'photo' && Number(item.slot || 0) === 0);
  if (!photo) return null;
  const formats = photo.formats && typeof photo.formats === 'object' ? (photo.formats as Record<string, unknown>) : {};
  const raw = (formats['9:16'] || photo.rect) as Record<string, unknown> | undefined;
  if (!raw) return null;
  const rect = { x: Number(raw.x), y: Number(raw.y), w: Number(raw.w), h: Number(raw.h) };
  return [rect.x, rect.y, rect.w, rect.h].every(Number.isFinite) && rect.w > 0 && rect.h > 0 ? rect : null;
}

const ROUND = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000;
/** Zwłoka przed pobraniem dokładnego podglądu z serwera (po ostatniej zmianie). */
const EXACT_DELAY_MS = 700;

/** Pierwsza klatka do edycji: wskazana albo pierwsza bez wideo. */
const startFrame = (frames: StoryTextFrame[], wanted: number) => (frames[wanted] && !frames[wanted].video
  ? wanted : Math.max(0, frames.findIndex((frame) => !frame.video)));

export default function SocialStoryTextsModal({ frames, initialFrame = 0, logos, layouts, coverStyle, shade, onClose, onDone }: {
  frames: StoryTextFrame[];
  initialFrame?: number;
  /** Logo z księgi znaku marki (u509). */
  logos: SocialStoryLogoOption[];
  /** Układy marki i gotowe (u510) — na klatce tylko z jednym zdjęciem. */
  layouts: SocialLayoutOption[];
  /** Styl okładki — start własnej kompozycji klatki. */
  coverStyle: SocialGraphicStyle;
  /** Kolor przyciemnienia marki — tło „Gradient” w podglądzie przybliżonym. */
  shade: string | null;
  onClose: () => void;
  onDone: (result: StoryFramesResult) => void;
}) {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const [texts, setTexts] = useState<SocialStoryText[][]>(() => frames.map((frame) => frame.texts.map((item) => ({ ...item }))));
  const [compositions, setCompositions] = useState<Array<SocialFrameComposition | null | undefined>>(() => frames.map((frame) => frame.composition));
  const frameLayouts = layouts.filter((option) => option.slots === 1 && !(option.definition as Record<string, unknown>).canvas && !option.archived);
  const [frameIndex, setFrameIndex] = useState(() => startFrame(frames, initialFrame));
  const [selected, setSelected] = useState<string | null>(() => frames[startFrame(frames, initialFrame)]?.texts[0]?.id || null);
  /** Przeciąganie napisu — przewijanie okna wyłączone, dokładny podgląd czeka. */
  const [dragging, setDragging] = useState(false);
  /** Prostokąty napisów względem ich pola (z układu; pole: 88% szerokości, środek w punkcie napisu) — trafienie palcem w cały napis. */
  const rects = useRef(new Map<string, { x: number; y: number; width: number; height: number }>());
  /** Warstwy z serwera: żądanie (JSON) → obraz (`null` — nie udało się); ostatnie kilka. */
  const [layers, setLayers] = useState<Record<string, string | null>>({});
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const pending = useRef(new Set<string>());

  // Podgląd 9:16 mieszczący się nad panelem edycji.
  const W = Math.floor(Math.min(screenWidth - spacing.md * 2, (screenHeight * 0.46 * 9) / 16));
  const H = Math.round((W * 16) / 9);
  const k = W / 1080;
  const frame = frames[frameIndex];
  const current = texts[frameIndex] || [];
  const active = current.find((item) => item.id === selected) || null;
  // Kompozycja klatki (u510): własna — styl albo układ i teksty zamiast stylu okładki.
  const composition = compositions[frameIndex];
  const setComposition = (next: SocialFrameComposition | null) => setCompositions((all) => all.map((item, index) => (index === frameIndex ? next : item)));
  const overlay = frame?.overlay && composition ? {
    ...frame.overlay, style: composition.style, headline: composition.headline.trim(), subline: composition.subline.trim(),
    kicker: composition.kicker.trim(), layout: composition.layout?.definition || null,
  } : frame?.overlay || null;
  const slotRect = composition?.layout ? layoutPhotoRect(composition.layout.definition) : null;

  // Warstwa bez napisów (od razu) i z napisami w foncie marki (po chwili bez zmian).
  const baseKey = overlay && !frame?.video ? JSON.stringify({ ...overlay, texts: [] }) : '';
  const exactKey = overlay && !frame?.video && current.length ? JSON.stringify({ ...overlay, texts: current }) : '';
  const load = (key: string) => {
    if (key in layersRef.current || pending.current.has(key)) return;
    pending.current.add(key);
    void socialOverlay(JSON.parse(key) as SocialOverlayRequest).then((uri) => {
      pending.current.delete(key);
      setLayers((all) => {
        const next = { ...all, [key]: uri };
        const keys = Object.keys(next);
        if (keys.length > 8) delete next[keys[0]];
        return next;
      });
    });
  };
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (baseKey) loadRef.current(baseKey);
  }, [baseKey]);
  useEffect(() => {
    if (!exactKey || dragging) return undefined;
    const timer = setTimeout(() => loadRef.current(exactKey), EXACT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [exactKey, dragging]);
  const exact = exactKey ? layers[exactKey] : undefined;
  const base = baseKey ? layers[baseKey] : undefined;
  const showExact = Boolean(exact) && !dragging;

  const update = (id: string, patch: Partial<SocialStoryText>) => {
    setTexts((all) => all.map((list, index) => (index === frameIndex ? list.map((item) => (item.id === id ? { ...item, ...patch } : item)) : list)));
  };
  const append = (item: SocialStoryText) => {
    if (current.length >= SOCIAL_STORY_TEXT_LIMITS.count) return;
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
  const logoOf = (id: string | undefined) => logos.find((logo) => logo.id === id) || null;
  const limits = active?.logo
    ? { min: SOCIAL_STORY_TEXT_LIMITS.logoMinSize, max: SOCIAL_STORY_TEXT_LIMITS.logoMaxSize, step: SOCIAL_STORY_TEXT_LIMITS.logoStep }
    : { min: SOCIAL_STORY_TEXT_LIMITS.minSize, max: SOCIAL_STORY_TEXT_LIMITS.maxSize, step: SOCIAL_STORY_TEXT_LIMITS.step };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={[styles.container, { paddingTop: Platform.OS === 'ios' ? 50 : spacing.md }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} hitSlop={8} accessibilityRole="button"><Text style={styles.cancel}>Anuluj</Text></TouchableOpacity>
          <Text style={styles.title}>Napisy na relacji</Text>
          <TouchableOpacity onPress={() => onDone({ texts, compositions })} hitSlop={8} accessibilityRole="button"><Text style={styles.done}>Gotowe</Text></TouchableOpacity>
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
              {photo && slotRect ? (
                // Układ klatki: zdjęcie w miejscu układu (wypełnienie środkiem; kadr ustawisz w CRM albo na Macu).
                <View style={{ position: 'absolute', left: slotRect.x * W, top: slotRect.y * H, width: slotRect.w * W, height: slotRect.h * H, overflow: 'hidden' }}>
                  <Image source={{ uri: photo.uri }} resizeMode="cover" style={StyleSheet.absoluteFill} />
                </View>
              ) : photo ? (
                <Image source={{ uri: photo.uri }} resizeMode={crop ? 'stretch' : 'cover'}
                  style={crop
                    ? { position: 'absolute', width: photoWidth, height: photoHeight, left: -crop.x * photoWidth, top: -crop.y * photoHeight }
                    : StyleSheet.absoluteFill} />
              ) : null}
              {showExact ? <Image source={{ uri: exact as string }} resizeMode="stretch" style={StyleSheet.absoluteFill} />
                : base ? <Image source={{ uri: base }} resizeMode="stretch" style={StyleSheet.absoluteFill} /> : null}
              {frame && !frame.video && overlay && (base === undefined || (exactKey && exact === undefined && !dragging)) && (
                <ActivityIndicator color={colors.primary.gold} style={styles.loading} />
              )}
              {current.map((item) => {
                const size = item.size * k;
                const box = item.background === 'box';
                const look = item.font === 'caption' ? styles.caption : styles.heading;
                const left = item.x * W - W * 0.44;
                const top = item.y * H - H / 2;
                const logo = item.logo ? logoOf(item.logo) : null;
                const lines = item.logo ? 1 : item.text.split('\n').length;
                // Napisy z aplikacji: widoczne, dopóki nie ma dokładnego podglądu z serwera (zawsze mierzone — trafienie palcem).
                return (
                  <View key={item.id} style={[styles.note, { left, top, width: W * 0.88, height: H, opacity: showExact ? 0 : 1 }]}>
                    {item.background === 'gradient' && (
                      <View style={{
                        position: 'absolute', left: -left - W * 0.06, width: W * 1.12, top: H / 2 - (lines * size * 1.24) / 2 - size * 0.9,
                        height: lines * size * 1.24 + size * 1.8, backgroundColor: shade || '#000000', opacity: 0.6,
                      }} />
                    )}
                    <View style={[styles.box, selected === item.id && styles.boxActive]}
                      onLayout={(event) => {
                        const layout = event.nativeEvent.layout;
                        rects.current.set(`${frameIndex}:${item.id}`, { x: layout.x, y: layout.y, width: layout.width, height: layout.height });
                      }}>
                      {item.logo ? (
                        <View style={box ? { backgroundColor: item.color, paddingHorizontal: size * 0.22, paddingVertical: size * 0.14, borderRadius: size * 0.16 } : null}>
                          {logo
                            ? <Image source={{ uri: logo.src }} resizeMode="contain" style={{ height: size, width: Math.min(W * 0.84, size * (logo.aspect || 3)) }} />
                            : <View style={{ height: size, width: size * 2 }} />}
                        </View>
                      ) : (
                        <Text style={[look, {
                          fontSize: size, lineHeight: size * 1.24, color: box ? socialStoryTextContrast(item.color) : item.color,
                          ...(box ? {
                            backgroundColor: item.color, paddingHorizontal: size * 0.32, paddingVertical: size * 0.1, borderRadius: size * 0.22, overflow: 'hidden' as const,
                          } : {}),
                          ...(item.background === 'shadow' ? {
                            textShadowColor: 'rgba(0,0,0,0.65)', textShadowOffset: { width: 0, height: size * 0.04 }, textShadowRadius: size * 0.22,
                          } : {}),
                        }]}>{item.text}</Text>
                      )}
                    </View>
                  </View>
                );
              })}
              {/* Ramka zaznaczenia także nad dokładnym podglądem. */}
              {showExact && active && (() => {
                const rect = rects.current.get(`${frameIndex}:${active.id}`);
                if (!rect) return null;
                return (
                  <View style={[styles.boxActive, styles.selection, {
                    left: active.x * W - W * 0.44 + rect.x, top: active.y * H - H / 2 + rect.y, width: rect.width, height: rect.height,
                  }]} />
                );
              })()}
            </View>
          </View>
          <Text style={[styles.muted, { textAlign: 'center' }]}>Przeciągnij napis palcem. Podgląd w foncie marki pojawia się chwilę po zmianie.</Text>

          {frame && !frame.video && composition !== undefined && (
            <View style={styles.panel}>
              <View style={styles.row}>
                <Text style={[styles.muted, { alignSelf: 'center' }]}>Kompozycja klatki:</Text>
                <TouchableOpacity style={[styles.chip, !composition && styles.chipActive]} onPress={() => setComposition(null)} accessibilityRole="button"
                  accessibilityState={{ selected: !composition }}>
                  <Text style={[styles.chipText, !composition && styles.chipTextActive]}>Jak okładka</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.chip, Boolean(composition) && styles.chipActive]} accessibilityRole="button" accessibilityState={{ selected: Boolean(composition) }}
                  onPress={() => { if (!composition) setComposition({ style: coverStyle, headline: '', subline: '', kicker: '', layout: null }); }}>
                  <Text style={[styles.chipText, Boolean(composition) && styles.chipTextActive]}>Własna</Text>
                </TouchableOpacity>
              </View>
              {composition && (
                <>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bar} contentContainerStyle={styles.chips}>
                    {SOCIAL_GRAPHIC_STYLE_LIST.map((style) => {
                      const on = !composition.layout && composition.style === style;
                      return (
                        <TouchableOpacity key={style} style={[styles.chip, on && styles.chipActive]} accessibilityRole="button" accessibilityState={{ selected: on }}
                          onPress={() => setComposition({ ...composition, style, layout: null })}>
                          <Text style={[styles.chipText, on && styles.chipTextActive]}>{SOCIAL_GRAPHIC_STYLES[style]}{style === coverStyle ? ' ★' : ''}</Text>
                        </TouchableOpacity>
                      );
                    })}
                    {frameLayouts.map((option) => {
                      const on = Boolean(composition.layout) && (option.id ? composition.layout?.id === option.id : composition.layout?.key === option.key);
                      return (
                        <TouchableOpacity key={option.id || option.key || option.name} style={[styles.chip, on && styles.chipActive]} accessibilityRole="button"
                          accessibilityState={{ selected: on }}
                          onPress={() => setComposition({ ...composition, layout: { id: option.id, key: option.key, name: option.name, definition: option.definition } })}>
                          <Text style={[styles.chipText, on && styles.chipTextActive]}>Układ: {option.name}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                  {composition.style !== 'photo' || composition.layout ? (
                    <>
                      <TextInput style={[styles.input, styles.line]} value={composition.headline} maxLength={SOCIAL_LIMITS.headline} placeholder="Tytuł klatki"
                        placeholderTextColor={colors.text.tertiary} onChangeText={(value) => setComposition({ ...composition, headline: value })} />
                      <TextInput style={[styles.input, styles.line]} value={composition.subline} maxLength={SOCIAL_LIMITS.subline} placeholder="Podpis"
                        placeholderTextColor={colors.text.tertiary} onChangeText={(value) => setComposition({ ...composition, subline: value })} />
                      <TextInput style={[styles.input, styles.line]} value={composition.kicker} maxLength={SOCIAL_LIMITS.kicker} placeholder="Napis nad tytułem (opcjonalnie)"
                        placeholderTextColor={colors.text.tertiary} onChangeText={(value) => setComposition({ ...composition, kicker: value })} />
                    </>
                  ) : null}
                </>
              )}
            </View>
          )}

          <View style={styles.row}>
            {current.map((item, index) => (
              <TouchableOpacity key={item.id} style={[styles.chip, selected === item.id && styles.chipActive]} onPress={() => setSelected(item.id)}
                accessibilityRole="button" accessibilityState={{ selected: selected === item.id }}>
                <Text style={[styles.chipText, selected === item.id && styles.chipTextActive]} numberOfLines={1}>
                  {index + 1}. {item.logo ? `Logo${logoOf(item.logo) ? ` · ${logoOf(item.logo)?.label}` : ''}` : item.text.split('\n')[0]}
                </Text>
              </TouchableOpacity>
            ))}
            {current.length < SOCIAL_STORY_TEXT_LIMITS.count && frame && !frame.video && (
              <>
                <TouchableOpacity style={[styles.chip, styles.add]} onPress={() => append(newSocialStoryText(current))} accessibilityRole="button">
                  <Feather name="plus" size={14} color={colors.primary.gold} /><Text style={styles.chipTextActive}>Dodaj napis</Text>
                </TouchableOpacity>
                {logos.length > 0 && (
                  <TouchableOpacity style={[styles.chip, styles.add]} onPress={() => append(newSocialStoryLogo(current, logos[0].id))} accessibilityRole="button">
                    <Feather name="image" size={14} color={colors.primary.gold} /><Text style={styles.chipTextActive}>Dodaj logo</Text>
                  </TouchableOpacity>
                )}
              </>
            )}
          </View>

          {active && (
            <View style={styles.panel}>
              {active.logo ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bar} contentContainerStyle={styles.chips}>
                  {logos.map((logo) => (
                    <TouchableOpacity key={logo.id} onPress={() => update(active.id, { logo: logo.id })} accessibilityRole="button" accessibilityLabel={`Logo: ${logo.label}`}
                      style={[styles.logoOption, active.logo === logo.id && styles.swatchActive]}>
                      <Image source={{ uri: logo.src }} resizeMode="contain" style={{ width: 84, height: 30 }} />
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              ) : (
                <TextInput style={styles.input} value={active.text} multiline maxLength={SOCIAL_STORY_TEXT_LIMITS.length} placeholder="Napis"
                  placeholderTextColor={colors.text.tertiary} onChangeText={(value) => update(active.id, { text: value })} />
              )}
              {(!active.logo || active.background === 'box') && (
                <View style={styles.row}>
                  {SOCIAL_STORY_TEXT_COLORS.map((color) => (
                    <TouchableOpacity key={color} onPress={() => update(active.id, { color })} accessibilityRole="button" accessibilityLabel={`Kolor ${color}`}
                      style={[styles.swatch, { backgroundColor: color }, active.color === color && styles.swatchActive]} />
                  ))}
                </View>
              )}
              <View style={styles.row}>
                {(Object.keys(SOCIAL_STORY_TEXT_BACKGROUNDS) as SocialStoryTextBackground[]).map((value) => (
                  <TouchableOpacity key={value} style={[styles.chip, active.background === value && styles.chipActive]} onPress={() => update(active.id, { background: value })}>
                    <Text style={[styles.chipText, active.background === value && styles.chipTextActive]}>{SOCIAL_STORY_TEXT_BACKGROUNDS[value]}</Text>
                  </TouchableOpacity>
                ))}
                {!active.logo && (Object.keys(SOCIAL_STORY_TEXT_FONTS) as SocialStoryTextFont[]).map((value) => (
                  <TouchableOpacity key={value} style={[styles.chip, active.font === value && styles.chipActive]} onPress={() => update(active.id, { font: value })}>
                    <Text style={[styles.chipText, active.font === value && styles.chipTextActive]}>{SOCIAL_STORY_TEXT_FONTS[value]}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={[styles.row, { alignItems: 'center' }]}>
                <TouchableOpacity style={styles.chip} disabled={active.size <= limits.min} accessibilityLabel="Mniejszy"
                  onPress={() => update(active.id, { size: Math.max(limits.min, active.size - limits.step) })}>
                  <Text style={styles.chipText}>A−</Text>
                </TouchableOpacity>
                <Text style={styles.muted}>{active.size}</Text>
                <TouchableOpacity style={styles.chip} disabled={active.size >= limits.max} accessibilityLabel="Większy"
                  onPress={() => update(active.id, { size: Math.min(limits.max, active.size + limits.step) })}>
                  <Text style={styles.chipText}>A+</Text>
                </TouchableOpacity>
                <View style={{ flex: 1 }} />
                <TouchableOpacity style={styles.link} onPress={() => remove(active.id)} accessibilityRole="button">
                  <Feather name="trash-2" size={16} color={colors.status.error} />
                  <Text style={[styles.chipText, { color: colors.status.error }]}>{active.logo ? 'Usuń logo' : 'Usuń napis'}</Text>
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
  selection: { position: 'absolute', borderWidth: 1, borderRadius: 4 },
  heading: { fontWeight: '700', textAlign: 'center' },
  caption: { fontWeight: '400', textAlign: 'center' },
  panel: { gap: spacing.sm },
  input: { marginHorizontal: spacing.md, borderWidth: 1, borderColor: colors.border.hover, borderRadius: borderRadius.md, padding: spacing.sm, color: colors.text.primary, backgroundColor: colors.background.tertiary, fontSize: typography.fontSizes.sm, minHeight: 64, textAlignVertical: 'top' },
  line: { minHeight: 40 },
  swatch: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)' },
  swatchActive: { borderWidth: 3, borderColor: colors.primary.gold },
  logoOption: { padding: 6, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.border.hover, backgroundColor: 'rgba(0,0,0,0.45)' },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: spacing.xs },
});
