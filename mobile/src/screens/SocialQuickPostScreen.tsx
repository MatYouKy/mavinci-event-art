import React, { useEffect, useLayoutEffect, useState } from 'react';
import {
  ActivityIndicator, Alert, FlatList, Image, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput,
  TouchableOpacity, View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useNavigation, useRoute } from '@react-navigation/native';
import { appPalette, colors, spacing, borderRadius, typography } from '../theme';
import {
  SOCIAL_LIMITS, SOCIAL_TAG_HINTS, SOCIAL_TAG_LIMITS, socialDateLabel, socialUsernames, socialVideoDuration, type SocialChannel, type SocialFormat,
} from '../lib/socialShared';
import {
  pickSocialPhoto, socialErrorMessage, socialGet, socialPost, uploadSocialPhoto, uploadSocialVideo, type PickedPhoto, type SocialAssetItem,
  type SocialEventOption, type SocialLibrary, type SocialPostDetail,
} from '../lib/socialApi';
import SocialMaterialsModal from '../components/Social/SocialMaterialsModal';
import { SocialAccountField } from '../components/Social/SocialSuggest';
import SocialCompositionPicker, { type SocialComposition } from '../components/Social/SocialCompositionPicker';
import ImageGalleryViewer from '../components/ImageViewer/ImageGalleryViewer';

/*
 * Szybki post lub relacja z szablonu marki (telefon): zdjęcie (aparat, galeria, biblioteka albo Materiały — u501), wydarzenie, rodzaj
 * (post 4:5, relacja 9:16 albo oba), tytuł i podpis grafiki, termin. Serwer kadruje automatycznie (propozycja z analizy
 * zdjęcia) i generuje grafiki z szablonu marki — te same pliki co w CRM i na Macu. Opis (także AI) i wysłanie do akceptacji —
 * na karcie posta, która otwiera się po utworzeniu.
 * Relacja (u505): Instagram i Facebook, kolejne zdjęcia — kolejne klatki; kompozycja (u509) — style i układy marki z miniaturami
 * (na starcie domyślny styl marki; „Samo zdjęcie” — bez logo i napisów);
 * „Opublikuj relację” (uprawnienie „Publikacja”) albo wysłanie do akceptacji — na karcie posta. `kind: 'story'` — start od relacji.
 * Wideo (u506): w relacji film z aparatu (do 60 s) albo z galerii, także jako kolejna klatka; w poście — same zdjęcia.
 * Oznaczenia w relacji (u508): konta Instagram z podpowiedziami (@), jak w oznaczeniach na karcie posta.
 */

type PickedAsset = { id: string; thumbnailUrl: string | null; kind?: string; durationMs?: number | null };

type Kind = 'post' | 'story' | 'both';
const KIND_LABELS: Record<Kind, string> = { post: 'Post 4:5', story: 'Relacja 9:16', both: 'Post + relacja' };
const KIND_CHANNELS: Record<Kind, SocialChannel[]> = {
  post: ['instagram_feed', 'facebook_feed'],
  story: ['instagram_story', 'facebook_story'],
  both: ['instagram_feed', 'facebook_feed', 'instagram_story', 'facebook_story'],
};
const KIND_FORMATS: Record<Kind, SocialFormat[]> = { post: ['4:5'], story: ['9:16'], both: ['4:5', '9:16'] };

export default function SocialQuickPostScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const [asset, setAsset] = useState<PickedAsset | null>(
    route.params?.assetId ? {
      id: route.params.assetId, thumbnailUrl: route.params.assetThumb ?? null, kind: route.params.assetKind, durationMs: route.params.assetDuration ?? null,
    } : null,
  );
  const [event, setEvent] = useState<{ id: string; name: string } | null>(
    route.params?.eventId ? { id: route.params.eventId, name: route.params.eventName || 'Event' } : null,
  );
  // Marka z ekranu Social media albo — dla zdjęcia z biblioteki — marka zdjęcia (serwer sprawdza zgodność).
  const [companyId, setCompanyId] = useState<string | null>(route.params?.companyId ?? null);
  const [kind, setKind] = useState<Kind>(route.params?.kind === 'story' ? 'story' : 'post');
  /** Kompozycja grafiki (u509): styl albo układ marki; `null` — jeszcze nie wczytano (serwer: domyślny styl marki). */
  const [composition, setComposition] = useState<SocialComposition | null>(null);
  const story = kind === 'story';
  const texts = !(composition && !composition.layout && composition.style === 'photo');
  const [headline, setHeadline] = useState('');
  const [subline, setSubline] = useState('');
  const [scheduledAt, setScheduledAt] = useState<Date | null>(null);
  const [picker, setPicker] = useState<'date' | 'time' | null>(null);
  const [eventModal, setEventModal] = useState(false);
  const [libraryModal, setLibraryModal] = useState(false);
  const [materialsModal, setMaterialsModal] = useState(false);
  /** Karuzela (post 4:5) i klatki relacji: kolejne zdjęcia z biblioteki marki. */
  const [extra, setExtra] = useState<PickedAsset[]>([]);
  const [extraModal, setExtraModal] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  /** Oznaczone konta w relacji Instagram (u508) — zapis razem z postem. */
  const [storyTags, setStoryTags] = useState<string[]>([]);
  const [tagError, setTagError] = useState<string | null>(null);
  const storyChannel = KIND_CHANNELS[kind].includes('instagram_story');
  const subject = story ? 'Relacja' : 'Szybki post';

  /** Konta z pola (jedno albo kilka po przecinku); `false` i komunikat — wpis, który nie jest nazwą konta, albo ponad limit. */
  const addStoryTags = (input: string) => {
    const { usernames, invalid } = socialUsernames(input);
    if (invalid.length || !usernames.length) {
      setTagError(`„${(invalid[0] || input).trim().slice(0, 60)}” to nie jest nazwa konta Instagram.`);
      return false;
    }
    const next = Array.from(new Set([...storyTags, ...usernames]));
    if (next.length > SOCIAL_TAG_LIMITS.storyTags) {
      setTagError(`Oznaczenia w relacji: najwyżej ${SOCIAL_TAG_LIMITS.storyTags}.`);
      return false;
    }
    setTagError(null);
    setStoryTags(next);
    return true;
  };

  useLayoutEffect(() => {
    navigation.setOptions({ title: subject.toLocaleUpperCase('pl-PL') });
  }, [navigation, subject]);

  const choosePhoto = async (source: 'camera' | 'library') => {
    try {
      const picked = await pickSocialPhoto(source, { video: story });
      if (picked) { setPhoto(picked); setAsset(null); }
    } catch (cause) {
      Alert.alert('Zdjęcie', socialErrorMessage(cause, 'Nie udało się wybrać zdjęcia.'));
    }
  };

  const create = async () => {
    if (!photo && !asset) { Alert.alert(subject, 'Wybierz zdjęcie.'); return; }
    // Wideo trafia tylko do relacji (Instagram i Facebook nie publikują go tu w poście z szablonu).
    if (!story && (photo?.kind === 'video' || asset?.kind === 'video' || extra.some((item) => item.kind === 'video'))) {
      Alert.alert(subject, 'Wideo trafia tylko do relacji — wybierz rodzaj „Relacja 9:16” albo zdjęcie.');
      return;
    }
    try {
      let assetId = asset?.id || null;
      let targetCompany = companyId;
      if (photo) {
        const video = photo.kind === 'video';
        setBusy(video ? 'Wysyłam wideo' : 'Wgrywam zdjęcie');
        const uploaded = video
          ? await uploadSocialVideo(photo, { eventId: event?.id || null, companyId: companyId || null },
            (fraction) => setBusy(`Wysyłam wideo — ${Math.round(fraction * 100)}%`))
          : await uploadSocialPhoto(photo, { eventId: event?.id || null, companyId: companyId || null });
        assetId = uploaded.asset?.id || uploaded.duplicateOf || null;
        if (!assetId) throw new Error(video ? 'Nie udało się dodać wideo do biblioteki.' : 'Nie udało się dodać zdjęcia do biblioteki.');
        // Plik jest już w bibliotece — dalej pracujemy na nim (bez ponownego wgrywania przy kolejnej próbie).
        targetCompany = uploaded.asset?.companyId || targetCompany;
        setAsset({
          id: assetId, thumbnailUrl: uploaded.asset?.thumbnailUrl ?? (video ? null : photo.uri),
          kind: video ? 'video' : 'photo', durationMs: video ? photo.durationMs ?? null : null,
        });
        setCompanyId(targetCompany);
        setPhoto(null);
      }
      setBusy(story ? 'Tworzę relację' : 'Tworzę grafiki');
      const detail = await socialPost<SocialPostDetail>('createPost', {
        companyId: targetCompany || null,
        assetId,
        eventId: event?.id || null,
        channels: KIND_CHANNELS[kind],
        formats: KIND_FORMATS[kind],
        headline: texts ? headline.trim() : '',
        subline: texts ? subline.trim() : '',
        scheduledAt: scheduledAt ? scheduledAt.toISOString() : null,
        ...(story ? { title: 'Relacja' } : {}),
        ...(composition ? { graphicStyle: composition.style } : {}),
        ...(composition?.layout ? { layout: composition.layout.id ? { id: composition.layout.id } : { key: composition.layout.key } } : {}),
        ...(extra.length ? { slides: extra.map((item) => ({ assetId: item.id })) } : {}),
        ...(storyChannel && storyTags.length ? { tags: { storyTags } } : {}),
      });
      navigation.replace('SocialPost', { postId: detail.post.id });
    } catch (cause) {
      Alert.alert(subject, socialErrorMessage(cause, story ? 'Nie udało się utworzyć relacji.' : 'Nie udało się utworzyć posta.'));
    } finally {
      setBusy(null);
    }
  };

  const previewVideo = photo ? photo.kind === 'video' : asset?.kind === 'video';
  const preview = previewVideo ? asset?.thumbnailUrl || null : photo?.uri || asset?.thumbnailUrl || null;
  const previewDuration = photo?.kind === 'video' ? photo.durationMs : asset?.durationMs;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={styles.container} contentContainerStyle={{ padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xxl }}
        keyboardShouldPersistTaps="handled">
        <Text style={styles.label}>{story ? 'Zdjęcie albo wideo' : 'Zdjęcie'}</Text>
        {preview ? <Image source={{ uri: preview }} style={styles.preview} resizeMode="cover" /> : (
          <View style={[styles.preview, styles.placeholder]}><Feather name={previewVideo ? 'film' : 'image'} size={32} color={colors.text.tertiary} /></View>
        )}
        {previewVideo && <Text style={styles.muted}>Wideo {socialVideoDuration(previewDuration)} — trafi do relacji w całości, bez logo i napisów.</Text>}
        <View style={styles.rowButtons}>
          <TouchableOpacity style={styles.secondary} onPress={() => void choosePhoto('camera')}><Feather name="camera" size={15} color={colors.primary.gold} /><Text style={styles.secondaryText}>Aparat</Text></TouchableOpacity>
          <TouchableOpacity style={styles.secondary} onPress={() => void choosePhoto('library')}><Feather name="image" size={15} color={colors.primary.gold} /><Text style={styles.secondaryText}>Galeria</Text></TouchableOpacity>
          <TouchableOpacity style={styles.secondary} onPress={() => setLibraryModal(true)}><Feather name="grid" size={15} color={colors.primary.gold} /><Text style={styles.secondaryText}>Biblioteka</Text></TouchableOpacity>
        </View>
        <View style={styles.rowButtons}>
          <TouchableOpacity style={[styles.secondary, !companyId && { opacity: 0.4 }]} onPress={() => setMaterialsModal(true)} disabled={!companyId}>
            <Feather name="hard-drive" size={15} color={colors.primary.gold} /><Text style={styles.secondaryText}>Z Materiałów</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.label}>{story ? 'Klatki relacji' : 'Karuzela'} — kolejne zdjęcia ({1 + extra.length}/{SOCIAL_LIMITS.slides + 1})</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
          {extra.map((item, index) => (
            <TouchableOpacity key={`${item.id}-${index}`} onPress={() => setExtra((current) => current.filter((_, position) => position !== index))}>
              {item.thumbnailUrl ? <Image source={{ uri: item.thumbnailUrl }} style={{ width: 72, height: 90, borderRadius: borderRadius.sm }} />
                : <View style={[styles.placeholder, { width: 72, height: 90 }]}>{item.kind === 'video' && <Feather name="film" size={18} color={colors.text.tertiary} />}</View>}
              <View style={{ position: 'absolute', top: 4, right: 4, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 10, padding: 2 }}>
                <Feather name="x" size={12} color={colors.white} />
              </View>
            </TouchableOpacity>
          ))}
          {extra.length < SOCIAL_LIMITS.slides && (
            <TouchableOpacity style={[styles.placeholder, { width: 72, height: 90, borderRadius: borderRadius.sm }]} onPress={() => setExtraModal(true)}>
              <Feather name="plus" size={20} color={colors.primary.gold} />
            </TouchableOpacity>
          )}
        </ScrollView>
        <Text style={styles.muted}>{story ? 'Każde zdjęcie to osobna klatka relacji, w tej kolejności.' : 'Instagram — przesuwane zdjęcia, Facebook — post z kilkoma zdjęciami.'} Kolejne zdjęcia: ten sam styl, bez tekstów. Dotknij zdjęcia, żeby je usunąć.</Text>

        <Text style={styles.label}>Event</Text>
        <TouchableOpacity style={styles.input} onPress={() => setEventModal(true)}>
          <Text style={{ color: event ? colors.text.primary : colors.text.tertiary }}>{event?.name || 'Wybierz event (opcjonalnie)'}</Text>
        </TouchableOpacity>

        <Text style={styles.label}>Rodzaj</Text>
        <View style={styles.rowButtons}>
          {(Object.keys(KIND_LABELS) as Kind[]).map((value) => (
            <TouchableOpacity key={value} style={[styles.chip, kind === value && styles.chipActive]} onPress={() => setKind(value)}>
              <Text style={[styles.chipText, kind === value && styles.chipTextActive]}>{KIND_LABELS[value]}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.label}>Kompozycja{composition?.layout ? ` — ${composition.layout.name}` : ''}</Text>
        <SocialCompositionPicker companyId={companyId} format={kind === 'post' ? '4:5' : '9:16'} photoUri={preview}
          headline={headline} subline={subline} value={composition} onChange={setComposition} />

        {texts && (
          <>
            <Text style={styles.label}>Tytuł na grafice ({headline.length}/{SOCIAL_LIMITS.headlineRecommended} zalecane)</Text>
            <TextInput style={styles.input} value={headline} onChangeText={setHeadline} maxLength={SOCIAL_LIMITS.headline} placeholder="Od koncepcji po ostatni akord" placeholderTextColor={colors.text.tertiary} />
            <Text style={styles.label}>Podpis (np. realizacja · miejsce)</Text>
            <TextInput style={styles.input} value={subline} onChangeText={setSubline} maxLength={SOCIAL_LIMITS.subline} placeholder="Jubileusz 30 lat · Hotel Marina" placeholderTextColor={colors.text.tertiary} />
          </>
        )}

        {storyChannel && (
          <>
            <Text style={styles.label}>Oznacz konta w relacji (@)</Text>
            {storyTags.length > 0 && (
              <View style={styles.tags}>
                {storyTags.map((username) => (
                  <TouchableOpacity key={username} style={styles.tag} accessibilityRole="button" accessibilityLabel={`Usuń oznaczenie @${username}`}
                    onPress={() => setStoryTags((current) => current.filter((item) => item !== username))}>
                    <Text style={styles.chipTextActive}>@{username}</Text>
                    <Feather name="x" size={12} color={colors.primary.gold} />
                  </TouchableOpacity>
                ))}
              </View>
            )}
            {storyTags.length < SOCIAL_TAG_LIMITS.storyTags && (
              <SocialAccountField companyId={companyId || ''} eventId={event?.id || null} accessibilityLabel="Konto w relacji"
                inputStyle={styles.input} buttonStyle={styles.iconButton} onAdd={addStoryTags} />
            )}
            {tagError ? <Text style={styles.error}>{tagError}</Text> : null}
            <Text style={styles.muted}>{SOCIAL_TAG_HINTS.storyTags}</Text>
          </>
        )}

        <Text style={styles.label}>Termin publikacji</Text>
        <View style={styles.rowButtons}>
          <TouchableOpacity style={[styles.input, { flex: 1 }]} onPress={() => setPicker('date')}>
            <Text style={{ color: scheduledAt ? colors.text.primary : colors.text.tertiary }}>{scheduledAt ? socialDateLabel(scheduledAt.toISOString()) : 'Bez terminu'}</Text>
          </TouchableOpacity>
          {scheduledAt && <TouchableOpacity style={styles.iconButton} onPress={() => setScheduledAt(null)}><Feather name="x" size={16} color={colors.text.secondary} /></TouchableOpacity>}
        </View>
        {picker && (
          <View>
            {Platform.OS === 'ios' && (
              <TouchableOpacity onPress={() => setPicker(picker === 'date' ? 'time' : null)}><Text style={[styles.secondaryText, { textAlign: 'right' }]}>{picker === 'date' ? 'Dalej: godzina' : 'Gotowe'}</Text></TouchableOpacity>
            )}
            <DateTimePicker
              value={scheduledAt || defaultDate()}
              mode={picker}
              display={Platform.OS === 'ios' ? 'spinner' : 'default'}
              is24Hour
              locale="pl-PL"
              minuteInterval={5}
              themeVariant={appPalette().scheme}
              onChange={(changeEvent, selected) => {
                if (Platform.OS === 'android') setPicker(picker === 'date' && changeEvent.type !== 'dismissed' ? 'time' : null);
                if (changeEvent.type === 'dismissed' || !selected) return;
                setScheduledAt(selected);
              }}
            />
          </View>
        )}

        <TouchableOpacity style={styles.primary} onPress={() => void create()} disabled={busy !== null}>
          <Text style={styles.primaryText}>{story ? 'Utwórz relację' : 'Utwórz post z szablonu marki'}</Text>
        </TouchableOpacity>
        <Text style={styles.muted}>{story
          ? 'Kadr dobierze serwer. Na następnym ekranie: „Opublikuj relację” albo wysłanie do akceptacji.'
          : 'Kadr dobierze serwer (propozycja z analizy zdjęcia) — możesz go poprawić w CRM albo na Macu. Opis, opisy AI i wysłanie do akceptacji — na następnym ekranie.'}</Text>
      </ScrollView>

      <EventModal visible={eventModal} companyId={companyId} onClose={() => setEventModal(false)} onPick={(value) => { setEvent({ id: value.id, name: value.name }); setEventModal(false); }} />
      <LibraryModal visible={libraryModal} companyId={companyId} videos={story} onClose={() => setLibraryModal(false)} onPick={(value) => {
        setAsset({ id: value.id, thumbnailUrl: value.thumbnailUrl, kind: value.kind, durationMs: value.durationMs ?? null });
        setCompanyId(value.companyId);
        setPhoto(null);
        if (!event && value.eventId) setEvent({ id: value.eventId, name: value.eventName || 'Event' });
        setLibraryModal(false);
      }} />
      <SocialMaterialsModal visible={materialsModal} companyId={companyId} single onClose={() => setMaterialsModal(false)} onDone={(assets) => {
        const value = assets[0];
        setMaterialsModal(false);
        if (!value) return;
        setAsset({ id: value.id, thumbnailUrl: value.thumbnailUrl });
        setCompanyId(value.companyId);
        setPhoto(null);
        if (!event && value.eventId) setEvent({ id: value.eventId, name: value.eventName || 'Event' });
      }} />
      <LibraryModal visible={extraModal} companyId={companyId} videos={story} onClose={() => setExtraModal(false)} onPick={(value) => {
        setExtraModal(false);
        if (asset && value.id === asset.id) return;
        setExtra((current) => (current.length >= SOCIAL_LIMITS.slides || current.some((item) => item.id === value.id) ? current
          : [...current, { id: value.id, thumbnailUrl: value.thumbnailUrl, kind: value.kind, durationMs: value.durationMs ?? null }]));
        if (!companyId) setCompanyId(value.companyId);
      }} />
      <Modal visible={busy !== null} transparent animationType="fade">
        <View style={styles.backdrop}><View style={styles.modalCard}><ActivityIndicator color={colors.primary.gold} size="large" /><Text style={styles.body}>{busy}…</Text></View></View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

function defaultDate() {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(18, 0, 0, 0);
  return date;
}

function EventModal({ visible, companyId, onClose, onPick }: {
  visible: boolean; companyId: string | null; onClose: () => void; onPick: (event: SocialEventOption) => void;
}) {
  const [query, setQuery] = useState('');
  const [events, setEvents] = useState<SocialEventOption[] | null>(null);
  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => {
      socialGet<{ events: SocialEventOption[] }>('events', { company: companyId, q: query.trim() })
        .then((result) => setEvents(result.events))
        .catch(() => setEvents([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [visible, query, companyId]);
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.container, { paddingTop: Platform.OS === 'ios' ? 50 : spacing.md }]}>
        <View style={styles.modalHeader}>
          <Text style={styles.title}>Event</Text>
          <TouchableOpacity onPress={onClose}><Feather name="x" size={22} color={colors.text.primary} /></TouchableOpacity>
        </View>
        <TextInput style={[styles.input, { marginHorizontal: spacing.md }]} value={query} onChangeText={setQuery} placeholder="Szukaj eventu" placeholderTextColor={colors.text.tertiary} />
        {!events ? <ActivityIndicator color={colors.primary.gold} style={{ marginTop: spacing.lg }} /> : (
          <FlatList data={events} keyExtractor={(item) => item.id} contentContainerStyle={{ padding: spacing.md, gap: spacing.sm }}
            ListEmptyComponent={<Text style={styles.muted}>Brak eventów.</Text>}
            renderItem={({ item }) => (
              <TouchableOpacity style={styles.listRow} onPress={() => onPick(item)}>
                <Text style={styles.body}>{item.name}</Text>
                <Text style={styles.muted}>{[item.date ? new Date(item.date).toLocaleDateString('pl-PL') : null, item.location, item.organizationName].filter(Boolean).join(' · ')}</Text>
              </TouchableOpacity>
            )} />
        )}
      </View>
    </Modal>
  );
}

/**
 * Biblioteka marki do wyboru; `videos` (relacja, u506) — także wideo, inaczej same zdjęcia. Przytrzymanie (u507) — podgląd na
 * całym ekranie (wersja robocza zdjęcia, okładka wideo) z wyborem; wybór dopiero po zamknięciu podglądu (iOS nie zamyka dwóch
 * okien naraz — zostawał czarny ekran).
 */
export function LibraryModal({ visible, companyId, onClose, onPick, videos = false }: {
  visible: boolean; companyId: string | null; onClose: () => void; onPick: (asset: SocialAssetItem) => void; videos?: boolean;
}) {
  const [library, setLibrary] = useState<SocialLibrary | null>(null);
  const [error, setError] = useState('');
  const [viewer, setViewer] = useState<number | null>(null);
  const viewable = (library?.assets || []).filter((item) => item.workUrl || item.thumbnailUrl);
  useEffect(() => {
    if (!visible) return;
    socialGet<SocialLibrary>('library', { company: companyId, status: 'ready', limit: '60', kind: videos ? null : 'photo' })
      .then((result) => { setLibrary(result); setError(''); })
      .catch((cause) => setError(socialErrorMessage(cause, 'Nie udało się pobrać biblioteki.')));
  }, [visible, companyId, videos]);
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.container, { paddingTop: Platform.OS === 'ios' ? 50 : spacing.md }]}>
        <View style={styles.modalHeader}>
          <Text style={styles.title}>Biblioteka</Text>
          <TouchableOpacity onPress={onClose}><Feather name="x" size={22} color={colors.text.primary} /></TouchableOpacity>
        </View>
        {error ? <Text style={[styles.muted, { padding: spacing.md }]}>{error}</Text> : !library ? <ActivityIndicator color={colors.primary.gold} style={{ marginTop: spacing.lg }} /> : (
          <FlatList data={library.assets} numColumns={3} keyExtractor={(item) => item.id} contentContainerStyle={{ padding: spacing.sm }}
            ListEmptyComponent={<Text style={styles.muted}>Biblioteka jest pusta.</Text>}
            renderItem={({ item }) => (
              <TouchableOpacity style={{ width: '33.33%', padding: 3 }} onPress={() => onPick(item)} delayLongPress={300}
                onLongPress={() => { const index = viewable.findIndex((entry) => entry.id === item.id); if (index >= 0) setViewer(index); }}>
                {item.thumbnailUrl ? <Image source={{ uri: item.thumbnailUrl }} style={{ width: '100%', aspectRatio: 0.8, borderRadius: borderRadius.sm }} />
                  : <View style={[styles.placeholder, { width: '100%', aspectRatio: 0.8, borderRadius: borderRadius.sm }]}>{item.kind === 'video' && <Feather name="film" size={20} color={colors.text.tertiary} />}</View>}
                {item.kind === 'video' && (
                  <View style={styles.videoBadge}><Feather name="film" size={10} color={colors.white} /><Text style={styles.videoBadgeText}>{socialVideoDuration(item.durationMs)}</Text></View>
                )}
              </TouchableOpacity>
            )} />
        )}
        {library && library.assets.length > 0 && <Text style={[styles.muted, { textAlign: 'center', padding: spacing.sm }]}>Przytrzymaj zdjęcie — podgląd na całym ekranie.</Text>}
      </View>
      <ImageGalleryViewer
        images={viewable.map((item) => ({
          uri: item.workUrl || item.thumbnailUrl || '',
          title: [item.title || item.originalName || (item.kind === 'video' ? 'Wideo' : 'Zdjęcie'), item.kind === 'video' ? `wideo ${socialVideoDuration(item.durationMs)}` : ''].filter(Boolean).join(' · '),
        }))}
        index={viewer}
        onClose={() => setViewer(null)}
        footer={(index) => {
          const item = viewable[index];
          if (!item) return null;
          return (
            <TouchableOpacity style={styles.primary} onPress={() => { setViewer(null); setTimeout(() => onPick(item), 500); }}>
              <Text style={styles.primaryText}>{item.kind === 'video' ? 'Wybierz to wideo' : 'Wybierz to zdjęcie'}</Text>
            </TouchableOpacity>
          );
        }}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background.primary },
  label: { color: colors.text.secondary, fontSize: typography.fontSizes.xs, marginBottom: -spacing.sm },
  title: { color: colors.text.primary, fontSize: typography.fontSizes.lg, fontWeight: typography.fontWeights.medium },
  body: { color: colors.text.primary, fontSize: typography.fontSizes.sm },
  muted: { color: colors.text.tertiary, fontSize: typography.fontSizes.xs },
  preview: { width: '100%', aspectRatio: 0.8, borderRadius: borderRadius.lg },
  placeholder: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background.tertiary },
  rowButtons: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  input: { borderWidth: 1, borderColor: colors.border.hover, borderRadius: borderRadius.md, padding: spacing.sm, color: colors.text.primary, backgroundColor: colors.background.tertiary, fontSize: typography.fontSizes.sm, minHeight: 42, justifyContent: 'center' },
  iconButton: { padding: spacing.sm },
  secondary: { flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border.hover, paddingVertical: spacing.sm, borderRadius: borderRadius.md },
  secondaryText: { color: colors.primary.gold, fontSize: typography.fontSizes.sm },
  chip: { flex: 1, alignItems: 'center', paddingVertical: spacing.sm, borderRadius: borderRadius.md, backgroundColor: colors.background.secondary },
  chipActive: { backgroundColor: 'rgba(211,187,115,0.18)' },
  chipText: { color: colors.text.secondary, fontSize: typography.fontSizes.xs },
  chipTextActive: { color: colors.primary.gold, fontWeight: typography.fontWeights.semibold },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: borderRadius.full, backgroundColor: 'rgba(211,187,115,0.18)' },
  error: { color: colors.status.error, fontSize: typography.fontSizes.xs },
  primary: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary.gold, paddingVertical: spacing.md, borderRadius: borderRadius.md },
  primaryText: { color: colors.background.primary, fontWeight: typography.fontWeights.semibold, fontSize: typography.fontSizes.sm },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  modalCard: { backgroundColor: colors.background.elevated, borderRadius: borderRadius.xl, padding: spacing.lg, alignItems: 'center', gap: spacing.sm },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: spacing.md },
  listRow: { padding: spacing.md, borderRadius: borderRadius.md, backgroundColor: colors.background.secondary, gap: 4 },
  videoBadge: { position: 'absolute', right: 7, bottom: 7, flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: 'rgba(0,0,0,0.7)', borderRadius: 8, paddingHorizontal: 5, paddingVertical: 1 },
  videoBadgeText: { color: colors.white, fontSize: 10 },
});
