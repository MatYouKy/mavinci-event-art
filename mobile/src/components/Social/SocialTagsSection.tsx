import React, { useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors, spacing, borderRadius, typography } from '../../theme';
import {
  SOCIAL_TAG_HINTS, SOCIAL_TAG_LIMITS, socialTagsSummary, socialUsernames, type SocialChannel, type SocialPlace,
  type SocialPlaceSuggestion, type SocialPostTags,
} from '../../lib/socialShared';
import { socialErrorMessage, socialPost } from '../../lib/socialApi';
import { SocialAccountField, SocialPlaceField } from './SocialSuggest';

/*
 * Oznaczenia posta w aplikacji (jak w CRM i na Macu; podpowiedzi — u504): lokalizacja wyszukiwana po nazwie lub adresie
 * (lista miejsc marki, wcześniejsze posty, Lokalizacje CRM — u576, strony z Facebooka) albo z wklejonego linku do strony na
 * Facebooku — miejsce spoza listy trafia od razu na listę marki (lokalizacja z CRM — z powiązaniem i kontem na Instagramie); współtwórcy Instagram (do 3), konta oznaczone na zdjęciach posta (numer
 * zdjęcia; miejsce na zdjęciu ustala serwer) i w relacji — z podpowiedziami znanych kont. Zapis razem z postem („Zapisz”).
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
  /** Event posta — jego kontakty są pierwsze w podpowiedziach kont. */
  eventId: string | null;
  onPlaces: (places: SocialPlace[]) => void;
  onBusy: (label: string | null) => void;
};

export default function SocialTagsSection({
  tags, onChange, editable, channels, photoCount, places, placeSuggestion, companyId, eventId, onPlaces, onBusy,
}: Props) {
  const [tagPhoto, setTagPhoto] = useState(1);
  const [error, setError] = useState<string | null>(null);

  const feed = channels.includes('instagram_feed');
  const photos = Math.max(1, Math.min(SOCIAL_TAG_LIMITS.photos, photoCount));
  const selected = tags.location ? places.find((place) => place.pageId === tags.location?.pageId) || null : null;

  /** Konta z pola (jedno albo kilka po przecinku); `null` i komunikat — wpis, który nie jest nazwą konta Instagram. */
  const accountNames = (input: string): string[] | null => {
    const { usernames, invalid } = socialUsernames(input);
    if (invalid.length || !usernames.length) {
      setError(`„${(invalid[0] || input).trim().slice(0, 60)}” to nie jest nazwa konta Instagram.`);
      return null;
    }
    setError(null);
    return usernames;
  };

  const addTo = (input: string, current: string[], limit: number, label: string, apply: (next: string[]) => void) => {
    const usernames = accountNames(input);
    if (!usernames) return false;
    const next = Array.from(new Set([...current, ...usernames]));
    if (next.length > limit) { setError(`${label}: najwyżej ${limit}.`); return false; }
    if (next.length !== current.length) apply(next);
    return true;
  };

  /** `false` — zapis miejsca się nie udał (formularz strony lokalizacji z CRM zostaje otwarty). */
  const choosePlace = async (place: SocialPlaceSuggestion, instagram?: string): Promise<boolean> => {
    if (place.source === 'saved' || place.source === 'used') {
      onChange({ ...tags, location: { pageId: place.pageId, name: place.name } });
      return true;
    }
    // Strona z Facebooka, z linku albo wklejona do lokalizacji z CRM — zapis na liście miejsc marki (nazwa i adres z Facebooka;
    // lokalizacja z CRM — z powiązaniem i kontem na Instagramie).
    onBusy('Dodaję miejsce');
    try {
      const result = await socialPost<{ place: SocialPlace; places: SocialPlace[] }>('placeSave', {
        companyId, facebook: place.pageId, name: place.name,
        ...(place.source === 'crm' ? { locationId: place.locationId, instagram: instagram || '' } : {}),
      });
      onPlaces(result.places);
      onChange({ ...tags, location: { pageId: result.place.pageId, name: result.place.name } });
      return true;
    } catch (cause) {
      Alert.alert('Social media', socialErrorMessage(cause, 'Nie udało się dodać miejsca.'));
      return false;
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
      {tags.location ? (
        <View style={styles.select}>
          <Feather name="map-pin" size={14} color={colors.primary.gold} />
          <View style={{ flex: 1 }}>
            <Text style={styles.selectText} numberOfLines={1}>{tags.location.name}</Text>
            {selected?.address ? <Text style={styles.muted} numberOfLines={1}>{selected.address}</Text> : null}
          </View>
          {editable && selected && (
            <TouchableOpacity onPress={() => removePlace(selected)} accessibilityRole="button" accessibilityLabel={`Usuń ${selected.name} z listy`} hitSlop={8}>
              <Feather name="trash-2" size={15} color={colors.text.tertiary} />
            </TouchableOpacity>
          )}
          {editable && (
            <TouchableOpacity onPress={() => onChange({ ...tags, location: null })} accessibilityRole="button" accessibilityLabel="Bez lokalizacji" hitSlop={8}>
              <Feather name="x" size={16} color={colors.text.tertiary} />
            </TouchableOpacity>
          )}
        </View>
      ) : editable ? (
        <SocialPlaceField companyId={companyId} inputStyle={styles.input} onPick={choosePlace} />
      ) : (
        <Text style={styles.muted}>Bez lokalizacji</Text>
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
        <SocialAccountField companyId={companyId} eventId={eventId} accessibilityLabel="Współtwórca" buttonIcon="user-plus"
          inputStyle={styles.input} buttonStyle={styles.button}
          onAdd={(input) => addTo(input, tags.collaborators, SOCIAL_TAG_LIMITS.collaborators, 'Współtwórcy', (collaborators) => onChange({ ...tags, collaborators }))} />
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
          <SocialAccountField companyId={companyId} eventId={eventId} accessibilityLabel="Konto do oznaczenia"
            inputStyle={styles.input} buttonStyle={styles.button}
            onAdd={(input) => {
              const usernames = accountNames(input);
              if (!usernames) return false;
              const photo = Math.min(tagPhoto, photos);
              const added = usernames.filter((username) => !tags.userTags.some((item) => item.username === username && item.photo === photo))
                .map((username) => ({ username, photo }));
              if (tags.userTags.length + added.length > SOCIAL_TAG_LIMITS.userTags) {
                setError(`Post może mieć najwyżej ${SOCIAL_TAG_LIMITS.userTags} oznaczeń kont.`);
                return false;
              }
              if (added.length) onChange({ ...tags, userTags: [...tags.userTags, ...added] });
              return true;
            }} />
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
            <SocialAccountField companyId={companyId} eventId={eventId} accessibilityLabel="Konto w relacji"
              inputStyle={styles.input} buttonStyle={styles.button}
              onAdd={(input) => addTo(input, tags.storyTags, SOCIAL_TAG_LIMITS.storyTags, 'Oznaczenia w relacji', (storyTags) => onChange({ ...tags, storyTags }))} />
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
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(211,187,115,0.12)' },
  chipText: { color: colors.text.primary, fontSize: typography.fontSizes.xs },
  photo: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1, borderColor: colors.border.hover },
  photoActive: { borderColor: colors.primary.gold },
  input: { borderWidth: 1, borderColor: colors.border.hover, borderRadius: borderRadius.md, paddingHorizontal: spacing.sm, paddingVertical: 8, color: colors.text.primary, backgroundColor: colors.background.tertiary, fontSize: typography.fontSizes.sm },
  select: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderWidth: 1, borderColor: colors.border.hover, borderRadius: borderRadius.md, paddingHorizontal: spacing.sm, paddingVertical: 10, backgroundColor: colors.background.tertiary },
  selectText: { flex: 1, color: colors.text.primary, fontSize: typography.fontSizes.sm },
  button: { alignItems: 'center', justifyContent: 'center', minWidth: 44, minHeight: 38, paddingHorizontal: spacing.sm, borderWidth: 1, borderColor: colors.border.hover, borderRadius: borderRadius.md },
});
