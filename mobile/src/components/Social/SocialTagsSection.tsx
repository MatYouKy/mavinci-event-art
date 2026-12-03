import React, { useState } from 'react';
import { Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors, spacing, borderRadius, typography } from '../../theme';
import {
  SOCIAL_TAG_HINTS, SOCIAL_TAG_LIMITS, socialTagsSummary, socialUsername, socialUsernames, type SocialChannel, type SocialPlace,
  type SocialPostTags,
} from '../../lib/socialShared';
import { socialErrorMessage, socialPost } from '../../lib/socialApi';

/*
 * Oznaczenia posta w aplikacji (jak w CRM i na Macu): lokalizacja z listy miejsc marki (strona na Facebooku z adresem),
 * współtwórcy Instagram (do 3), konta oznaczone na zdjęciach posta (numer zdjęcia; miejsce na zdjęciu ustala serwer)
 * i w relacji. Zapis razem z postem („Zapisz”). Nowe miejsce — link albo numer ID strony na Facebooku, od razu na liście marki.
 */

type Props = {
  tags: SocialPostTags;
  onChange: (tags: SocialPostTags) => void;
  editable: boolean;
  channels: SocialChannel[];
  photoCount: number;
  places: SocialPlace[];
  placeSuggestion: SocialPlace | null;
  companyId: string;
  onPlaces: (places: SocialPlace[]) => void;
  onBusy: (label: string | null) => void;
};

export default function SocialTagsSection({
  tags, onChange, editable, channels, photoCount, places, placeSuggestion, companyId, onPlaces, onBusy,
}: Props) {
  const [placesOpen, setPlacesOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [facebook, setFacebook] = useState('');
  const [placeName, setPlaceName] = useState('');
  const [collaborator, setCollaborator] = useState('');
  const [tagName, setTagName] = useState('');
  const [tagPhoto, setTagPhoto] = useState(1);
  const [storyName, setStoryName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const feed = channels.includes('instagram_feed');
  const photos = Math.max(1, Math.min(SOCIAL_TAG_LIMITS.photos, photoCount));
  const selected = tags.location ? places.find((place) => place.pageId === tags.location?.pageId) || null : null;

  const merged = (input: string, current: string[], limit: number, label: string): string[] | null => {
    const { usernames, invalid } = socialUsernames(input);
    if (invalid.length) { setError(`„${invalid[0]}” to nie jest nazwa konta Instagram.`); return null; }
    const next = Array.from(new Set([...current, ...usernames]));
    if (next.length > limit) { setError(`${label}: najwyżej ${limit}.`); return null; }
    setError(null);
    return next;
  };

  const savePlace = async () => {
    onBusy('Dodaję miejsce');
    try {
      const result = await socialPost<{ place: SocialPlace; places: SocialPlace[] }>('placeSave', {
        companyId, facebook: facebook.trim(), name: placeName.trim(),
      });
      onPlaces(result.places);
      onChange({ ...tags, location: { pageId: result.place.pageId, name: result.place.name } });
      setAdding(false); setFacebook(''); setPlaceName(''); setPlacesOpen(false);
    } catch (cause) {
      Alert.alert('Social media', socialErrorMessage(cause, 'Nie udało się dodać miejsca.'));
    } finally {
      onBusy(null);
    }
  };

  const removePlace = (place: SocialPlace) => {
    Alert.alert('Usunąć miejsce z listy?', `„${place.name}” zniknie z listy miejsc marki. Posty z tą lokalizacją ją zachowają.`, [
      { text: 'Anuluj', style: 'cancel' },
      {
        text: 'Usuń z listy', style: 'destructive', onPress: async () => {
          onBusy('Usuwam miejsce');
          try {
            const result = await socialPost<{ places: SocialPlace[] }>('placeDelete', { id: place.id });
            onPlaces(result.places);
          } catch (cause) {
            Alert.alert('Social media', socialErrorMessage(cause, 'Nie udało się usunąć miejsca.'));
          } finally {
            onBusy(null);
          }
        },
      },
    ]);
  };

  const chip = (label: string, onRemove: () => void, key: string) => (
    <View key={key} style={styles.chip}>
      <Text style={styles.chipText}>{label}</Text>
      {editable && (
        <TouchableOpacity onPress={onRemove} accessibilityRole="button" accessibilityLabel={`Usuń ${label}`} hitSlop={8}>
          <Feather name="x" size={14} color={colors.text.tertiary} />
        </TouchableOpacity>
      )}
    </View>
  );

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <Text style={styles.label}>Oznaczenia</Text>
        <Text style={styles.muted} numberOfLines={1}>{socialTagsSummary(tags)}</Text>
      </View>

      <Text style={styles.subLabel}>Lokalizacja</Text>
      <TouchableOpacity style={styles.select} disabled={!editable} onPress={() => setPlacesOpen((open) => !open)}
        accessibilityRole="button" accessibilityLabel="Lokalizacja posta">
        <Feather name="map-pin" size={14} color={colors.primary.gold} />
        <Text style={styles.selectText} numberOfLines={1}>{tags.location?.name || 'Bez lokalizacji'}</Text>
        {editable && <Feather name={placesOpen ? 'chevron-up' : 'chevron-down'} size={16} color={colors.text.tertiary} />}
      </TouchableOpacity>
      {placesOpen && (
        <View style={styles.list}>
          <TouchableOpacity style={styles.option} onPress={() => { onChange({ ...tags, location: null }); setPlacesOpen(false); }}>
            <Text style={styles.optionText}>Bez lokalizacji</Text>
          </TouchableOpacity>
          {places.map((place) => (
            <View key={place.id} style={styles.optionRow}>
              <TouchableOpacity style={{ flex: 1 }} onPress={() => { onChange({ ...tags, location: { pageId: place.pageId, name: place.name } }); setPlacesOpen(false); }}>
                <Text style={[styles.optionText, place.pageId === tags.location?.pageId && { color: colors.primary.gold }]}>{place.name}</Text>
                {!!place.address && <Text style={styles.muted}>{place.address}</Text>}
              </TouchableOpacity>
              <TouchableOpacity onPress={() => removePlace(place)} accessibilityRole="button" accessibilityLabel={`Usuń ${place.name} z listy`} hitSlop={8}>
                <Feather name="trash-2" size={15} color={colors.text.tertiary} />
              </TouchableOpacity>
            </View>
          ))}
          {adding ? (
            <View style={{ gap: spacing.xs }}>
              <TextInput value={facebook} onChangeText={setFacebook} style={styles.input} autoCapitalize="none" autoCorrect={false}
                placeholder="Link do strony na Facebooku albo jej numer ID" placeholderTextColor={colors.text.tertiary} />
              <TextInput value={placeName} onChangeText={setPlaceName} maxLength={SOCIAL_TAG_LIMITS.placeName} style={styles.input}
                placeholder="Nazwa (puste — nazwa strony z Facebooka)" placeholderTextColor={colors.text.tertiary} />
              <Text style={styles.muted}>Numer ID: na Facebooku strona miejsca → Informacje → Przejrzystość strony.</Text>
              <View style={styles.row}>
                <TouchableOpacity style={[styles.button, !facebook.trim() && styles.disabled]} disabled={!facebook.trim()} onPress={() => void savePlace()}>
                  <Text style={styles.buttonText}>Dodaj miejsce</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.button} onPress={() => setAdding(false)}><Text style={styles.buttonText}>Anuluj</Text></TouchableOpacity>
              </View>
            </View>
          ) : (
            <TouchableOpacity onPress={() => setAdding(true)}><Text style={styles.link}>+ Nowe miejsce</Text></TouchableOpacity>
          )}
        </View>
      )}
      {editable && !tags.location && placeSuggestion && (
        <TouchableOpacity onPress={() => onChange({ ...tags, location: { pageId: placeSuggestion.pageId, name: placeSuggestion.name } })}>
          <Text style={styles.link}>Użyj miejsca eventu: {placeSuggestion.name}</Text>
        </TouchableOpacity>
      )}
      {selected?.hasLocation === false && <Text style={styles.warning}>Ta strona nie ma adresu — Instagram nie przyjmie lokalizacji (Facebook tak).</Text>}
      <Text style={styles.muted}>{SOCIAL_TAG_HINTS.location}</Text>

      <Text style={styles.subLabel}>Współtwórcy (Instagram)</Text>
      <View style={styles.chips}>
        {tags.collaborators.map((name) => chip(`@${name}`, () => onChange({ ...tags, collaborators: tags.collaborators.filter((item) => item !== name) }), name))}
      </View>
      {editable && tags.collaborators.length < SOCIAL_TAG_LIMITS.collaborators && (
        <View style={styles.row}>
          <TextInput value={collaborator} onChangeText={setCollaborator} style={[styles.input, { flex: 1 }]} autoCapitalize="none" autoCorrect={false}
            placeholder="@konto" placeholderTextColor={colors.text.tertiary} accessibilityLabel="Współtwórca" />
          <TouchableOpacity style={[styles.button, !collaborator.trim() && styles.disabled]} disabled={!collaborator.trim()} accessibilityLabel="Dodaj współtwórcę"
            onPress={() => {
              const next = merged(collaborator, tags.collaborators, SOCIAL_TAG_LIMITS.collaborators, 'Współtwórcy');
              if (next) { onChange({ ...tags, collaborators: next }); setCollaborator(''); }
            }}>
            <Feather name="user-plus" size={16} color={colors.primary.gold} />
          </TouchableOpacity>
        </View>
      )}
      {tags.collaborators.length > 0 && !feed && <Text style={styles.warning}>Współtwórcy działają w poście na Instagramie — włącz kanał „Instagram — post”.</Text>}
      <Text style={styles.muted}>{SOCIAL_TAG_HINTS.collaborators}</Text>

      <Text style={styles.subLabel}>Oznaczone konta na zdjęciach</Text>
      <View style={styles.chips}>
        {tags.userTags.map((tag) => chip(photos > 1 ? `@${tag.username} · zdj. ${tag.photo}` : `@${tag.username}`,
          () => onChange({ ...tags, userTags: tags.userTags.filter((item) => item !== tag) }), `${tag.username}:${tag.photo}`))}
      </View>
      {editable && tags.userTags.length < SOCIAL_TAG_LIMITS.userTags && (
        <>
          <View style={styles.row}>
            <TextInput value={tagName} onChangeText={setTagName} style={[styles.input, { flex: 1 }]} autoCapitalize="none" autoCorrect={false}
              placeholder="@konto" placeholderTextColor={colors.text.tertiary} accessibilityLabel="Konto do oznaczenia" />
            <TouchableOpacity style={[styles.button, !tagName.trim() && styles.disabled]} disabled={!tagName.trim()} accessibilityLabel="Dodaj oznaczenie"
              onPress={() => {
                const username = socialUsername(tagName);
                if (!username) { setError(`„${tagName.trim()}” to nie jest nazwa konta Instagram.`); return; }
                const photo = Math.min(tagPhoto, photos);
                setError(null);
                if (!tags.userTags.some((item) => item.username === username && item.photo === photo)) {
                  onChange({ ...tags, userTags: [...tags.userTags, { username, photo }] });
                }
                setTagName('');
              }}>
              <Feather name="plus" size={16} color={colors.primary.gold} />
            </TouchableOpacity>
          </View>
          {photos > 1 && (
            <View style={styles.chips}>
              {Array.from({ length: photos }, (_, index) => index + 1).map((number) => (
                <TouchableOpacity key={number} onPress={() => setTagPhoto(number)}
                  style={[styles.photo, Math.min(tagPhoto, photos) === number && styles.photoActive]}>
                  <Text style={[styles.chipText, Math.min(tagPhoto, photos) === number && { color: colors.primary.gold }]}>zdj. {number}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </>
      )}
      {tags.userTags.length > 0 && !feed && <Text style={styles.warning}>Oznaczenia na zdjęciach działają w poście na Instagramie — włącz kanał „Instagram — post”.</Text>}
      <Text style={styles.muted}>{SOCIAL_TAG_HINTS.userTags}</Text>

      {(channels.includes('instagram_story') || tags.storyTags.length > 0) && (
        <>
          <Text style={styles.subLabel}>Oznaczone konta w relacji</Text>
          <View style={styles.chips}>
            {tags.storyTags.map((name) => chip(`@${name}`, () => onChange({ ...tags, storyTags: tags.storyTags.filter((item) => item !== name) }), name))}
          </View>
          {editable && tags.storyTags.length < SOCIAL_TAG_LIMITS.storyTags && (
            <View style={styles.row}>
              <TextInput value={storyName} onChangeText={setStoryName} style={[styles.input, { flex: 1 }]} autoCapitalize="none" autoCorrect={false}
                placeholder="@konto" placeholderTextColor={colors.text.tertiary} accessibilityLabel="Konto w relacji" />
              <TouchableOpacity style={[styles.button, !storyName.trim() && styles.disabled]} disabled={!storyName.trim()} accessibilityLabel="Dodaj oznaczenie w relacji"
                onPress={() => {
                  const next = merged(storyName, tags.storyTags, SOCIAL_TAG_LIMITS.storyTags, 'Oznaczenia w relacji');
                  if (next) { onChange({ ...tags, storyTags: next }); setStoryName(''); }
                }}>
                <Feather name="plus" size={16} color={colors.primary.gold} />
              </TouchableOpacity>
            </View>
          )}
          <Text style={styles.muted}>{SOCIAL_TAG_HINTS.storyTags}</Text>
        </>
      )}
      {!!error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.xs, padding: spacing.md, borderRadius: borderRadius.lg, backgroundColor: colors.background.secondary },
  headerRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.sm },
  label: { color: colors.text.primary, fontSize: typography.fontSizes.md, fontWeight: typography.fontWeights.medium },
  subLabel: { color: colors.text.secondary, fontSize: typography.fontSizes.xs, marginTop: spacing.sm },
  muted: { color: colors.text.tertiary, fontSize: typography.fontSizes.xs, flexShrink: 1 },
  warning: { color: colors.status.warning, fontSize: typography.fontSizes.xs },
  error: { color: colors.status.error, fontSize: typography.fontSizes.xs },
  link: { color: colors.primary.gold, fontSize: typography.fontSizes.sm, paddingVertical: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(211,187,115,0.12)' },
  chipText: { color: colors.text.primary, fontSize: typography.fontSizes.xs },
  photo: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1, borderColor: colors.border.hover },
  photoActive: { borderColor: colors.primary.gold },
  input: { borderWidth: 1, borderColor: colors.border.hover, borderRadius: borderRadius.md, paddingHorizontal: spacing.sm, paddingVertical: 8, color: colors.text.primary, backgroundColor: colors.background.tertiary, fontSize: typography.fontSizes.sm },
  select: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderWidth: 1, borderColor: colors.border.hover, borderRadius: borderRadius.md, paddingHorizontal: spacing.sm, paddingVertical: 10, backgroundColor: colors.background.tertiary },
  selectText: { flex: 1, color: colors.text.primary, fontSize: typography.fontSizes.sm },
  list: { gap: spacing.xs, padding: spacing.sm, borderRadius: borderRadius.md, backgroundColor: colors.background.tertiary },
  option: { paddingVertical: 6 },
  optionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 6 },
  optionText: { color: colors.text.primary, fontSize: typography.fontSizes.sm },
  button: { alignItems: 'center', justifyContent: 'center', minWidth: 44, minHeight: 38, paddingHorizontal: spacing.sm, borderWidth: 1, borderColor: colors.border.hover, borderRadius: borderRadius.md },
  buttonText: { color: colors.primary.gold, fontSize: typography.fontSizes.sm },
  disabled: { opacity: 0.4 },
});
