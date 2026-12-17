import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Image, KeyboardAvoidingView, Modal, PanResponder, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
  useWindowDimensions,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors, spacing, borderRadius, typography } from '../../theme';
import {
  SOCIAL_LIMITS, SOCIAL_STORY_TEXT_BACKGROUNDS, SOCIAL_STORY_TEXT_COLORS, SOCIAL_STORY_TEXT_FONTS, SOCIAL_STORY_TEXT_LIMITS, newSocialStoryLogo,
  newSocialStoryText, socialStoryTextContrast, type SocialCrop, type SocialStoryLogoOption, type SocialStoryText, type SocialStoryTextBackground,
} from '../../lib/socialShared';
import { socialOverlay, type SocialFrameComposition, type SocialOverlayRequest } from '../../lib/socialApi';
import SocialCompositionPicker from './SocialCompositionPicker';

/*
 * Edytor relacji na telefonie (u511) — jak w Instagramie, wszystko na zdjęciu: grafika na całym ekranie, narzędzia na
 * grafice (Aa — napis, logo z księgi znaku, kompozycja — styl albo układ i teksty), napis dotknięciem otwiera się do edycji
 * nad klawiaturą (kolory nad klawiaturą, tło: brak / pasek / cień / gradient, font tytułu albo podpisu, wielkość), napis
 * i logo przeciągasz palcem, zmieniasz wielkość dwoma palcami i usuwasz, upuszczając na kosz. Klatki relacji — pasek
 * miniatur u dołu. Podgląd: zdjęcie w kadrze i warstwa z serwera (ten sam HTML i Chromium co grafika) — z napisami w foncie
 * z księgi znaku chwilę po zmianie; w trakcie przeciągania i pisania napisy rysuje aplikacja (font przybliżony).
 * Jedno okno (bez okien zagnieżdżonych — iOS); rodzic montuje je tylko na czas edycji (kopia — „Anuluj” nic nie zmienia).
 */

export type StoryEditorFrame = {
  key: string;
  label: string;
  /** Zdjęcie w kadrze 9:16 (wersja robocza; brak kadru — wypełnienie środkiem); `null` — brak zdjęcia. */
  photo: { uri: string; crop: SocialCrop | null } | null;
  video: boolean;
  texts: SocialStoryText[];
  /** Okładka — kompozycja posta (styl albo układ i teksty); kolejna klatka — własna albo `null` (styl okładki bez tekstów). */
  composition: SocialFrameComposition | null;
};
export type StoryEditorTool = 'text' | 'logo' | 'composition';
/** Wynik: napisy i kompozycje klatek (kolejność jak `frames`; okładka — zawsze kompozycja). */
export type StoryEditorResult = { texts: SocialStoryText[][]; compositions: Array<SocialFrameComposition | null> };

type Editing = { id: string; draft: SocialStoryText; isNew: boolean };
type Gesture = {
  id: string | null; baseX: number; baseY: number; moved: boolean; started: number;
  pinch: { distance: number; size: number } | null; rebase: boolean;
};

const ROUND = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000;
/** Zwłoka przed pobraniem dokładnego podglądu z serwera (po ostatniej zmianie). */
const EXACT_DELAY_MS = 700;
const BACKGROUND_ORDER: SocialStoryTextBackground[] = ['none', 'box', 'shadow', 'gradient'];
const TOP_BAR = 52;
const STRIP = 72;
const HINT = 34;

/** Prostokąt miejsca zdjęcia 0 w układzie (format 9:16) — podgląd zdjęcia w układzie. */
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

export default function SocialStoryTextsModal({ companyId, templateId, frames, initialFrame = 0, initialTool = null, logos, shade, onClose, onDone }: {
  companyId: string;
  templateId: string | null;
  frames: StoryEditorFrame[];
  initialFrame?: number;
  /** Narzędzie od razu po otwarciu (przyciski na grafice karty posta). */
  initialTool?: StoryEditorTool | null;
  /** Logo z księgi znaku marki (u509). */
  logos: SocialStoryLogoOption[];
  /** Kolor przyciemnienia marki — tło „Gradient” w podglądzie przybliżonym. */
  shade: string | null;
  onClose: () => void;
  onDone: (result: StoryEditorResult) => void;
}) {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const start = frames[initialFrame] && !frames[initialFrame].video ? initialFrame : Math.max(0, frames.findIndex((frame) => !frame.video));
  // Narzędzie z karty posta: od razu nowy napis albo logo (gdy klatka ma jeszcze miejsce).
  const startRoom = Boolean(frames[start]) && !frames[start].video && frames[start].texts.length < SOCIAL_STORY_TEXT_LIMITS.count;
  const startLogo = initialTool === 'logo' && logos.length === 1 && startRoom ? newSocialStoryLogo(frames[start].texts, logos[0].id) : null;
  const [texts, setTexts] = useState<SocialStoryText[][]>(() => frames.map((frame, index) => [
    ...frame.texts.map((item) => ({ ...item })), ...(index === start && startLogo ? [startLogo] : []),
  ]));
  const [compositions, setCompositions] = useState<Array<SocialFrameComposition | null>>(() => frames.map((frame) => frame.composition));
  const [frameIndex, setFrameIndex] = useState(start);
  const [selected, setSelected] = useState<string | null>(startLogo?.id || null);
  const [editing, setEditing] = useState<Editing | null>(() => {
    if (initialTool !== 'text' || !startRoom) return null;
    const draft = newSocialStoryText(frames[start].texts, '');
    return { id: draft.id, draft, isNew: true };
  });
  const [sheet, setSheet] = useState<'composition' | 'logos' | null>(() => (initialTool === 'composition' ? 'composition'
    : initialTool === 'logo' && logos.length > 1 ? 'logos' : null));
  /** Przeciąganie (kosz widoczny) i palec nad koszem. */
  const [drag, setDrag] = useState<{ id: string; overTrash: boolean } | null>(null);
  /** Prostokąty napisów względem ich pola (z układu; pole: 88% szerokości, środek w punkcie napisu) — trafienie palcem w cały napis. */
  const rects = useRef(new Map<string, { x: number; y: number; width: number; height: number }>());
  /** Warstwy z serwera: żądanie (JSON) → obraz (`null` — nie udało się); ostatnie kilka. */
  const [layers, setLayers] = useState<Record<string, string | null>>({});
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const pending = useRef(new Set<string>());

  // Grafika 9:16 na całej dostępnej wysokości (pasek u góry, miniatury klatek u dołu).
  const top = Platform.OS === 'ios' ? 50 : spacing.sm;
  const available = screenHeight - top - TOP_BAR - HINT - (frames.length > 1 ? STRIP : spacing.md) - spacing.md;
  const W = Math.floor(Math.min(screenWidth - spacing.sm * 2, (available * 9) / 16));
  const H = Math.round((W * 16) / 9);
  const k = W / 1080;
  const frame = frames[frameIndex];
  const current = texts[frameIndex] || [];
  const active = current.find((item) => item.id === selected) || null;
  const cover = compositions[0];
  const composition = compositions[frameIndex];
  const setComposition = (next: SocialFrameComposition | null) => setCompositions((all) => all.map((item, index) => (index === frameIndex ? next : item)));

  // Warstwa klatki: okładka i klatka z własną kompozycją — jej styl albo układ i teksty; pozostałe — styl okładki bez tekstów.
  const own = composition || null;
  const overlay: Omit<SocialOverlayRequest, 'texts' | 'thumb'> | null = frame && !frame.video ? {
    companyId, templateId, format: '9:16',
    style: own ? own.style : cover?.style || 'classic',
    headline: own ? own.headline.trim() : '', subline: own ? own.subline.trim() : '', kicker: own ? own.kicker.trim() : '',
    layout: own?.layout?.definition || null,
  } : null;
  const slotRect = own?.layout ? layoutPhotoRect(own.layout.definition) : null;

  // Warstwa bez napisów (od razu) i z napisami w foncie marki (po chwili bez zmian).
  const baseKey = overlay ? JSON.stringify({ ...overlay, texts: [] }) : '';
  const exactKey = overlay && current.length ? JSON.stringify({ ...overlay, texts: current }) : '';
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
    if (!exactKey || drag || editing) return undefined;
    const timer = setTimeout(() => loadRef.current(exactKey), EXACT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [exactKey, drag, editing]);
  const exact = exactKey ? layers[exactKey] : undefined;
  const base = baseKey ? layers[baseKey] : undefined;
  const showExact = Boolean(exact) && !drag && !editing;

  const changeTexts = (update: (list: SocialStoryText[]) => SocialStoryText[]) => {
    setTexts((all) => all.map((list, index) => (index === frameIndex ? update(list) : list)));
  };
  const update = (id: string, patch: Partial<SocialStoryText>) => changeTexts((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  const remove = (id: string) => {
    changeTexts((list) => list.filter((item) => item.id !== id));
    setSelected(null);
  };
  const full = current.length >= SOCIAL_STORY_TEXT_LIMITS.count;
  const startText = () => {
    if (!frame || frame.video) return;
    if (full) { Alert.alert('Napisy', `Klatka może mieć najwyżej ${SOCIAL_STORY_TEXT_LIMITS.count} napisów i logo.`); return; }
    const draft = newSocialStoryText(current, '');
    setSheet(null);
    setEditing({ id: draft.id, draft, isNew: true });
  };
  const addLogo = (id: string) => {
    if (!frame || frame.video || full) return;
    const item = newSocialStoryLogo(current, id);
    changeTexts((list) => [...list, item]);
    setSelected(item.id);
    setSheet(null);
  };
  const finishEditing = () => {
    if (!editing) return;
    const text = editing.draft.text.replace(/\s+$/g, '');
    if (!text.trim()) {
      if (!editing.isNew) remove(editing.id);
    } else if (editing.isNew) {
      changeTexts((list) => [...list, { ...editing.draft, text }]);
      setSelected(editing.id);
    } else {
      update(editing.id, { ...editing.draft, text });
      setSelected(editing.id);
    }
    setEditing(null);
  };
  const editDraft = (patch: Partial<SocialStoryText>) => setEditing((value) => (value ? { ...value, draft: { ...value.draft, ...patch } } : value));

  // Gesty na grafice: przeciąganie napisu (od miejsca dotknięcia), dwa palce — wielkość, upuszczenie na kosz — usunięcie,
  // dotknięcie napisu — edycja, logo — zaznaczenie, pustego miejsca — odznaczenie.
  const gesture = useRef<Gesture | null>(null);
  const state = useRef({ current, W, H, frameIndex });
  state.current = { current, W, H, frameIndex };
  const pan = useMemo(() => {
    const hitTest = (x: number, y: number) => {
      const { current: list, W: width, H: height, frameIndex: index } = state.current;
      let hit: SocialStoryText | null = null;
      let nearest = 44;
      for (const item of list) {
        const rect = rects.current.get(`${index}:${item.id}`);
        const left = item.x * width - width * 0.44 + (rect?.x || 0);
        const topEdge = item.y * height - height / 2 + (rect?.y || 0);
        const inside = rect && x >= left - 12 && x <= left + rect.width + 12 && y >= topEdge - 12 && y <= topEdge + rect.height + 12;
        const distance = inside ? 0 : Math.hypot(item.x * width - x, item.y * height - y);
        if (distance <= nearest) { hit = item; nearest = distance; }
      }
      return hit;
    };
    const overTrash = (x: number, y: number) => {
      const { W: width, H: height } = state.current;
      return Math.hypot(x - width / 2, y - (height - 48)) <= 40;
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: (event) => {
        const hit = hitTest(event.nativeEvent.locationX, event.nativeEvent.locationY);
        gesture.current = { id: hit?.id || null, baseX: hit?.x || 0, baseY: hit?.y || 0, moved: false, started: Date.now(), pinch: null, rebase: false };
        if (hit) setSelected(hit.id);
      },
      onPanResponderMove: (event, move) => {
        const gest = gesture.current;
        if (!gest?.id) return;
        const { current: list, W: width, H: height, frameIndex: index } = state.current;
        const item = list.find((entry) => entry.id === gest.id);
        if (!item) return;
        const touches = event.nativeEvent.touches;
        if (touches.length >= 2) {
          const distance = Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY);
          if (!gest.pinch) gest.pinch = { distance: Math.max(1, distance), size: item.size };
          const min = item.logo ? SOCIAL_STORY_TEXT_LIMITS.logoMinSize : SOCIAL_STORY_TEXT_LIMITS.minSize;
          const max = item.logo ? SOCIAL_STORY_TEXT_LIMITS.logoMaxSize : SOCIAL_STORY_TEXT_LIMITS.maxSize;
          const size = Math.round(Math.min(max, Math.max(min, (gest.pinch.size * distance) / gest.pinch.distance)));
          gest.moved = true;
          gest.rebase = true;
          setTexts((all) => all.map((entries, position) => (position === index ? entries.map((entry) => (entry.id === item.id ? { ...entry, size } : entry)) : entries)));
          return;
        }
        if (gest.rebase) {
          // Po zmianie wielkości dalej przesuwamy od bieżącego miejsca (bez skoku).
          gest.baseX = item.x - move.dx / width;
          gest.baseY = item.y - move.dy / height;
          gest.pinch = null;
          gest.rebase = false;
        }
        if (!gest.moved && Math.abs(move.dx) + Math.abs(move.dy) < 6) return;
        gest.moved = true;
        const x = ROUND(gest.baseX + move.dx / width);
        const y = ROUND(gest.baseY + move.dy / height);
        setDrag({ id: item.id, overTrash: overTrash(event.nativeEvent.locationX, event.nativeEvent.locationY) });
        setTexts((all) => all.map((entries, position) => (position === index ? entries.map((entry) => (entry.id === item.id ? { ...entry, x, y } : entry)) : entries)));
      },
      onPanResponderRelease: (event) => {
        const gest = gesture.current;
        gesture.current = null;
        setDrag(null);
        if (!gest?.id) { setSelected(null); return; }
        const { current: list, frameIndex: index } = state.current;
        const item = list.find((entry) => entry.id === gest.id);
        if (!item) return;
        if (gest.moved && overTrash(event.nativeEvent.locationX, event.nativeEvent.locationY)) {
          setTexts((all) => all.map((entries, position) => (position === index ? entries.filter((entry) => entry.id !== item.id) : entries)));
          setSelected(null);
          return;
        }
        // Dotknięcie napisu (bez przesunięcia) — edycja nad klawiaturą.
        if (!gest.moved && Date.now() - gest.started < 400 && !item.logo) setEditing({ id: item.id, draft: { ...item }, isNew: false });
      },
      onPanResponderTerminate: () => { gesture.current = null; setDrag(null); },
      onPanResponderTerminationRequest: () => false,
    });
  }, []);

  const changed = JSON.stringify([texts, compositions]) !== JSON.stringify([frames.map((item) => item.texts), frames.map((item) => item.composition)]);
  const close = () => {
    if (!changed) { onClose(); return; }
    Alert.alert('Odrzucić zmiany?', 'Napisy i kompozycje z tej edycji nie zostaną zapisane.', [
      { text: 'Wróć', style: 'cancel' },
      { text: 'Odrzuć', style: 'destructive', onPress: onClose },
    ]);
  };

  const photo = frame?.photo || null;
  const crop = photo?.crop || null;
  const photoWidth = crop ? W / Math.max(crop.w, 0.01) : W;
  const photoHeight = crop ? H / Math.max(crop.h, 0.01) : H;
  const logoOf = (id: string | undefined) => logos.find((logo) => logo.id === id) || null;
  const nextBackground = (value: SocialStoryTextBackground) => BACKGROUND_ORDER[(BACKGROUND_ORDER.indexOf(value) + 1) % BACKGROUND_ORDER.length];
  const pickerValue = composition ? { style: composition.style, layout: composition.layout } : { style: cover?.style || 'classic', layout: null };
  const editSize = editing ? Math.min(44, Math.max(20, editing.draft.size * k)) : 0;

  return (
    <Modal visible animationType="slide" onRequestClose={close}>
      <View style={[styles.container, { paddingTop: top }]}>
        <View style={styles.header}>
          <TouchableOpacity onPress={close} hitSlop={10} accessibilityRole="button" accessibilityLabel="Anuluj"><Feather name="x" size={26} color={colors.white} /></TouchableOpacity>
          <Text style={styles.title}>{frames.length > 1 ? `${frame?.label || ''} · ${frameIndex + 1}/${frames.length}` : 'Relacja'}</Text>
          <TouchableOpacity onPress={() => onDone({ texts, compositions })} style={styles.done} accessibilityRole="button"><Text style={styles.doneText}>Gotowe</Text></TouchableOpacity>
        </View>

        <View style={[styles.frame, { width: W, height: H }]}>
          {/* Podgląd bez dotyku — gesty łapie warstwa nad nim. */}
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            {photo && slotRect ? (
              <View style={{ position: 'absolute', left: slotRect.x * W, top: slotRect.y * H, width: slotRect.w * W, height: slotRect.h * H, overflow: 'hidden' }}>
                <Image source={{ uri: photo.uri }} resizeMode="cover" style={StyleSheet.absoluteFill} />
              </View>
            ) : photo ? (
              <Image source={{ uri: photo.uri }} resizeMode={crop ? 'stretch' : 'cover'}
                style={crop ? { position: 'absolute', width: photoWidth, height: photoHeight, left: -crop.x * photoWidth, top: -crop.y * photoHeight } : StyleSheet.absoluteFill} />
            ) : null}
            {showExact ? <Image source={{ uri: exact as string }} resizeMode="stretch" style={StyleSheet.absoluteFill} />
              : base ? <Image source={{ uri: base }} resizeMode="stretch" style={StyleSheet.absoluteFill} /> : null}
            {overlay && (base === undefined || (exactKey && exact === undefined && !drag && !editing)) && <ActivityIndicator color={colors.primary.gold} style={styles.loading} />}
            {current.map((item) => {
              const size = item.size * k;
              const box = item.background === 'box';
              const left = item.x * W - W * 0.44;
              const topEdge = item.y * H - H / 2;
              const logo = item.logo ? logoOf(item.logo) : null;
              const lines = item.logo ? 1 : item.text.split('\n').length;
              const hidden = showExact || editing?.id === item.id;
              return (
                <View key={item.id} style={[styles.note, { left, top: topEdge, width: W * 0.88, height: H, opacity: hidden ? 0 : 1 }]}>
                  {item.background === 'gradient' && (
                    <View style={{
                      position: 'absolute', left: -left - W * 0.06, width: W * 1.12, top: H / 2 - (lines * size * 1.24) / 2 - size * 0.9,
                      height: lines * size * 1.24 + size * 1.8, backgroundColor: shade || '#000000', opacity: 0.6,
                    }} />
                  )}
                  <View style={styles.box} onLayout={(event) => {
                    const layout = event.nativeEvent.layout;
                    rects.current.set(`${frameIndex}:${item.id}`, { x: layout.x, y: layout.y, width: layout.width, height: layout.height });
                  }}>
                    {item.logo ? (
                      <View style={box ? { backgroundColor: item.color, paddingHorizontal: size * 0.22, paddingVertical: size * 0.14, borderRadius: size * 0.16 } : null}>
                        {logo ? <Image source={{ uri: logo.src }} resizeMode="contain" style={{ height: size, width: Math.min(W * 0.84, size * (logo.aspect || 3)) }} />
                          : <View style={{ height: size, width: size * 2 }} />}
                      </View>
                    ) : (
                      <Text style={[item.font === 'caption' ? styles.caption : styles.heading, {
                        fontSize: size, lineHeight: size * 1.24, color: box ? socialStoryTextContrast(item.color) : item.color,
                        ...(box ? { backgroundColor: item.color, paddingHorizontal: size * 0.32, paddingVertical: size * 0.1, borderRadius: size * 0.22, overflow: 'hidden' as const } : {}),
                        ...(item.background === 'shadow' ? { textShadowColor: 'rgba(0,0,0,0.65)', textShadowOffset: { width: 0, height: size * 0.04 }, textShadowRadius: size * 0.22 } : {}),
                      }]}>{item.text}</Text>
                    )}
                  </View>
                </View>
              );
            })}
            {active && !editing && (() => {
              const rect = rects.current.get(`${frameIndex}:${active.id}`);
              if (!rect) return null;
              return <View style={[styles.selection, { left: active.x * W - W * 0.44 + rect.x, top: active.y * H - H / 2 + rect.y, width: rect.width, height: rect.height }]} />;
            })()}
          </View>

          {/* Gesty: przeciąganie, dwa palce, dotknięcie. */}
          <View style={StyleSheet.absoluteFill} {...pan.panHandlers} />

          {frame?.video ? (
            <View style={styles.videoNote}><Text style={styles.videoText}>Wideo trafia do relacji bez obróbki — bez napisów i kompozycji.</Text></View>
          ) : !drag && (
            <View style={styles.tools}>
              <TouchableOpacity style={styles.tool} onPress={startText} accessibilityRole="button" accessibilityLabel="Dodaj napis">
                <Text style={styles.toolText}>Aa</Text>
              </TouchableOpacity>
              {logos.length > 0 && (
                <TouchableOpacity style={styles.tool} accessibilityRole="button" accessibilityLabel="Dodaj logo"
                  onPress={() => (logos.length === 1 ? addLogo(logos[0].id) : setSheet(sheet === 'logos' ? null : 'logos'))}>
                  <Feather name="award" size={20} color={colors.white} />
                </TouchableOpacity>
              )}
              <TouchableOpacity style={[styles.tool, sheet === 'composition' && styles.toolActive]} accessibilityRole="button" accessibilityLabel="Kompozycja"
                onPress={() => setSheet(sheet === 'composition' ? null : 'composition')}>
                <Feather name="layers" size={20} color={colors.white} />
              </TouchableOpacity>
            </View>
          )}

          {/* Zaznaczone logo: wariant, tło, wielkość, usunięcie. */}
          {active?.logo && !drag && !sheet && (
            <View style={styles.bar}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.barRow}>
                {logos.map((logo) => (
                  <TouchableOpacity key={logo.id} onPress={() => update(active.id, { logo: logo.id })} accessibilityLabel={`Logo: ${logo.label}`}
                    style={[styles.logoOption, active.logo === logo.id && styles.logoActive]}>
                    <Image source={{ uri: logo.src }} resizeMode="contain" style={{ width: 56, height: 22 }} />
                  </TouchableOpacity>
                ))}
                <TouchableOpacity style={styles.barButton} onPress={() => update(active.id, { background: nextBackground(active.background) })}>
                  <Text style={styles.barText}>{SOCIAL_STORY_TEXT_BACKGROUNDS[active.background]}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.barButton} onPress={() => remove(active.id)} accessibilityLabel="Usuń logo">
                  <Feather name="trash-2" size={16} color={colors.white} />
                </TouchableOpacity>
              </ScrollView>
            </View>
          )}

          {drag && (
            <View style={[styles.trash, drag.overTrash && styles.trashActive, { left: W / 2 - 28, top: H - 76 }]} pointerEvents="none">
              <Feather name="trash-2" size={24} color={colors.white} />
            </View>
          )}
        </View>

        {!drag && !editing && !sheet && (
          <Text style={styles.hint}>Przeciągnij napis palcem, dwoma palcami zmień wielkość, upuść na kosz, żeby usunąć. Dotknij napisu, żeby go zmienić.</Text>
        )}

        {frames.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.strip} contentContainerStyle={styles.stripRow}>
            {frames.map((item, index) => (
              <TouchableOpacity key={item.key} onPress={() => { setFrameIndex(index); setSelected(null); }} accessibilityRole="button"
                accessibilityLabel={`Klatka ${index + 1}`} style={[styles.thumb, index === frameIndex && styles.thumbActive]}>
                {item.photo ? <Image source={{ uri: item.photo.uri }} resizeMode="cover" style={StyleSheet.absoluteFill} /> : null}
                {item.video && <View style={styles.thumbVideo}><Feather name="film" size={12} color={colors.white} /></View>}
                <Text style={styles.thumbLabel}>{index + 1}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}

        {/* Arkusze na dole: logo do dodania, kompozycja klatki. */}
        {sheet && (
          <KeyboardAvoidingView style={styles.sheetLayer} behavior={Platform.OS === 'ios' ? 'padding' : undefined} pointerEvents="box-none">
            <View style={styles.sheet}>
              <View style={styles.sheetHeader}>
                <Text style={styles.sheetTitle}>{sheet === 'logos' ? 'Logo z księgi znaku' : frameIndex === 0 ? 'Kompozycja okładki' : `Kompozycja klatki ${frameIndex + 1}`}</Text>
                <TouchableOpacity onPress={() => setSheet(null)} hitSlop={10} accessibilityRole="button"><Text style={styles.sheetDone}>Gotowe</Text></TouchableOpacity>
              </View>
              {sheet === 'logos' ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.barRow}>
                  {logos.map((logo) => (
                    <TouchableOpacity key={logo.id} onPress={() => addLogo(logo.id)} accessibilityLabel={`Dodaj logo: ${logo.label}`} style={styles.logoCard}>
                      <Image source={{ uri: logo.src }} resizeMode="contain" style={{ width: 96, height: 40 }} />
                      <Text style={styles.sheetMuted} numberOfLines={1}>{logo.label}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              ) : (
                <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: spacing.sm }}>
                  {frameIndex > 0 && (
                    <View style={styles.barRow}>
                      <TouchableOpacity style={[styles.chip, !composition && styles.chipActive]} onPress={() => setComposition(null)}>
                        <Text style={[styles.chipText, !composition && styles.chipTextActive]}>Jak okładka</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={[styles.chip, Boolean(composition) && styles.chipActive]}
                        onPress={() => { if (!composition) setComposition({ style: cover?.style || 'classic', headline: '', subline: '', kicker: '', layout: null }); }}>
                        <Text style={[styles.chipText, Boolean(composition) && styles.chipTextActive]}>Własna</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                  <SocialCompositionPicker companyId={companyId} templateId={templateId} format="9:16" photoUri={photo?.uri || null}
                    headline={composition?.headline || ''} subline={composition?.subline || ''} value={pickerValue}
                    onChange={(value) => setComposition({
                      style: value.style, headline: composition?.headline || '', subline: composition?.subline || '', kicker: composition?.kicker || '',
                      layout: value.layout?.definition ? { id: value.layout.id, key: value.layout.key, name: value.layout.name, definition: value.layout.definition } : null,
                    })} />
                  {composition && (composition.style !== 'photo' || composition.layout) && (
                    <>
                      <TextInput style={styles.sheetInput} value={composition.headline} maxLength={SOCIAL_LIMITS.headline} placeholder="Tytuł"
                        placeholderTextColor="rgba(255,255,255,0.4)" onChangeText={(value) => setComposition({ ...composition, headline: value })} />
                      <TextInput style={styles.sheetInput} value={composition.subline} maxLength={SOCIAL_LIMITS.subline} placeholder="Podpis"
                        placeholderTextColor="rgba(255,255,255,0.4)" onChangeText={(value) => setComposition({ ...composition, subline: value })} />
                      <TextInput style={styles.sheetInput} value={composition.kicker} maxLength={SOCIAL_LIMITS.kicker} placeholder="Napis nad tytułem (opcjonalnie)"
                        placeholderTextColor="rgba(255,255,255,0.4)" onChangeText={(value) => setComposition({ ...composition, kicker: value })} />
                    </>
                  )}
                  {!composition && <Text style={styles.sheetMuted}>Styl okładki bez tytułu i podpisu. Wybierz styl albo układ — klatka dostanie własną kompozycję.</Text>}
                </ScrollView>
              )}
            </View>
          </KeyboardAvoidingView>
        )}

        {/* Edycja napisu nad klawiaturą — jak w Instagramie. */}
        {editing && (
          <View style={styles.editLayer}>
            <KeyboardAvoidingView style={{ flex: 1, paddingTop: top }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
              <View style={styles.editTop}>
                <TouchableOpacity style={styles.editButton} onPress={() => editDraft({ background: nextBackground(editing.draft.background) })}
                  accessibilityLabel={`Tło: ${SOCIAL_STORY_TEXT_BACKGROUNDS[editing.draft.background]}`}>
                  <Text style={styles.editButtonText}>{SOCIAL_STORY_TEXT_BACKGROUNDS[editing.draft.background]}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.editButton} onPress={() => editDraft({ font: editing.draft.font === 'title' ? 'caption' : 'title' })}>
                  <Text style={styles.editButtonText}>{SOCIAL_STORY_TEXT_FONTS[editing.draft.font]}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.editButton} accessibilityLabel="Mniejszy"
                  onPress={() => editDraft({ size: Math.max(SOCIAL_STORY_TEXT_LIMITS.minSize, editing.draft.size - SOCIAL_STORY_TEXT_LIMITS.step) })}>
                  <Text style={styles.editButtonText}>A−</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.editButton} accessibilityLabel="Większy"
                  onPress={() => editDraft({ size: Math.min(SOCIAL_STORY_TEXT_LIMITS.maxSize, editing.draft.size + SOCIAL_STORY_TEXT_LIMITS.step) })}>
                  <Text style={styles.editButtonText}>A+</Text>
                </TouchableOpacity>
                <View style={{ flex: 1 }} />
                <TouchableOpacity onPress={finishEditing} style={styles.done} accessibilityRole="button"><Text style={styles.doneText}>Gotowe</Text></TouchableOpacity>
              </View>
              <View style={styles.editCenter}>
                <TextInput autoFocus multiline value={editing.draft.text} maxLength={SOCIAL_STORY_TEXT_LIMITS.length} placeholder="Napisz coś…"
                  placeholderTextColor="rgba(255,255,255,0.5)" onChangeText={(value) => editDraft({ text: value })}
                  style={[editing.draft.font === 'caption' ? styles.caption : styles.heading, styles.editInput, {
                    fontSize: editSize, lineHeight: editSize * 1.24,
                    color: editing.draft.background === 'box' ? socialStoryTextContrast(editing.draft.color) : editing.draft.color,
                    ...(editing.draft.background === 'box' ? { backgroundColor: editing.draft.color, borderRadius: editSize * 0.22 } : {}),
                    ...(editing.draft.background === 'gradient' ? { backgroundColor: shade ? `${shade}cc` : 'rgba(0,0,0,0.6)' } : {}),
                    ...(editing.draft.background === 'shadow' ? { textShadowColor: 'rgba(0,0,0,0.65)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6 } : {}),
                  }]} />
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" style={styles.colors} contentContainerStyle={styles.barRow}>
                {SOCIAL_STORY_TEXT_COLORS.map((color) => (
                  <TouchableOpacity key={color} onPress={() => editDraft({ color })} accessibilityLabel={`Kolor ${color}`}
                    style={[styles.swatch, { backgroundColor: color }, editing.draft.color === color && styles.swatchActive]} />
                ))}
              </ScrollView>
            </KeyboardAvoidingView>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  header: { height: TOP_BAR, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md },
  title: { color: colors.white, fontSize: typography.fontSizes.sm, fontWeight: typography.fontWeights.semibold },
  done: { backgroundColor: colors.primary.gold, borderRadius: borderRadius.full, paddingHorizontal: 14, paddingVertical: 7 },
  doneText: { color: '#111111', fontSize: typography.fontSizes.sm, fontWeight: typography.fontWeights.semibold },
  frame: { alignSelf: 'center', overflow: 'hidden', borderRadius: borderRadius.lg, backgroundColor: '#111' },
  loading: { position: 'absolute', top: 12, left: 12 },
  note: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  box: { padding: 2, maxWidth: '100%' },
  selection: { position: 'absolute', borderWidth: 1, borderStyle: 'dashed', borderColor: colors.primary.gold, borderRadius: 4 },
  heading: { fontWeight: '700', textAlign: 'center' },
  caption: { fontWeight: '400', textAlign: 'center' },
  tools: { position: 'absolute', top: spacing.sm, right: spacing.sm, gap: spacing.sm },
  tool: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)' },
  toolActive: { backgroundColor: 'rgba(211,187,115,0.75)' },
  toolText: { color: colors.white, fontSize: 17, fontWeight: '700' },
  videoNote: { position: 'absolute', left: spacing.sm, right: spacing.sm, top: spacing.sm, padding: spacing.sm, borderRadius: borderRadius.md, backgroundColor: 'rgba(0,0,0,0.55)' },
  videoText: { color: colors.white, fontSize: typography.fontSizes.xs, textAlign: 'center' },
  bar: { position: 'absolute', left: spacing.sm, right: 60, top: spacing.sm, borderRadius: borderRadius.md, backgroundColor: 'rgba(0,0,0,0.6)', paddingVertical: 6 },
  barRow: { gap: spacing.xs, paddingHorizontal: spacing.sm, alignItems: 'center' },
  barButton: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: borderRadius.full, borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)' },
  barText: { color: colors.white, fontSize: typography.fontSizes.xs },
  logoOption: { padding: 4, borderRadius: borderRadius.sm, borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' },
  logoActive: { borderColor: colors.primary.gold, borderWidth: 2 },
  trash: { position: 'absolute', width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.55)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)' },
  trashActive: { backgroundColor: colors.status.error, transform: [{ scale: 1.15 }] },
  hint: { color: 'rgba(255,255,255,0.55)', fontSize: 11, textAlign: 'center', paddingHorizontal: spacing.lg, marginTop: 6 },
  strip: { flexGrow: 0, flexShrink: 0, marginTop: spacing.sm },
  stripRow: { gap: spacing.xs, paddingHorizontal: spacing.md },
  thumb: { width: 34, height: 60, borderRadius: 6, overflow: 'hidden', backgroundColor: '#222', borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'flex-end' },
  thumbActive: { borderColor: colors.primary.gold },
  thumbVideo: { position: 'absolute', top: 3, right: 3 },
  thumbLabel: { color: colors.white, fontSize: 10, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 3, marginBottom: 2 },
  sheetLayer: { ...StyleSheet.absoluteFillObject, justifyContent: 'flex-end' },
  sheet: { maxHeight: '58%', backgroundColor: 'rgba(18,20,32,0.97)', borderTopLeftRadius: borderRadius.xl, borderTopRightRadius: borderRadius.xl, padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.sm },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { color: colors.white, fontSize: typography.fontSizes.md, fontWeight: typography.fontWeights.semibold },
  sheetDone: { color: colors.primary.gold, fontSize: typography.fontSizes.md, fontWeight: typography.fontWeights.semibold },
  sheetMuted: { color: 'rgba(255,255,255,0.55)', fontSize: typography.fontSizes.xs },
  sheetInput: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)', borderRadius: borderRadius.md, padding: spacing.sm, color: colors.white, fontSize: typography.fontSizes.sm },
  logoCard: { width: 112, alignItems: 'center', gap: 4, padding: 6, borderRadius: borderRadius.md, backgroundColor: 'rgba(0,0,0,0.4)' },
  chip: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  chipActive: { borderColor: colors.primary.gold, backgroundColor: 'rgba(211,187,115,0.2)' },
  chipText: { color: 'rgba(255,255,255,0.8)', fontSize: typography.fontSizes.xs },
  chipTextActive: { color: colors.primary.gold },
  editLayer: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.72)' },
  editTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, height: TOP_BAR },
  editButton: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: borderRadius.full, borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)' },
  editButtonText: { color: colors.white, fontSize: typography.fontSizes.xs, fontWeight: typography.fontWeights.semibold },
  editCenter: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg },
  editInput: { minWidth: 120, maxWidth: '100%', paddingHorizontal: 12, paddingVertical: 6 },
  colors: { flexGrow: 0, flexShrink: 0, paddingVertical: spacing.sm },
  swatch: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: 'rgba(255,255,255,0.85)' },
  swatchActive: { borderWidth: 4, borderColor: colors.primary.gold },
});
