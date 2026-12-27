import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, Alert, FlatList, Modal, RefreshControl, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { colors, spacing, borderRadius, typography } from '../theme';
import {
  archiveWhiteboard, createWhiteboard, listWhiteboards, whiteboardWhen, type WhiteboardSummary, type WhiteboardVisibility,
} from '../lib/whiteboardsApi';

/*
 * Tablice (u562) w aplikacji — lista jak w CRM: wyszukiwanie, nowa tablica (zespołu albo prywatna), usuwanie własnych.
 * Tablica otwiera się na pełnym ekranie (`Whiteboard`) i działa na żywo z komputerami i Makiem. Z karty spotkania/eventu:
 * parametry `meetingId` / `eventId` — od razu tablica tego spotkania/eventu (istniejąca albo nowa).
 */
export default function WhiteboardsScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const [boards, setBoards] = useState<WhiteboardSummary[] | null>(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [visibility, setVisibility] = useState<WhiteboardVisibility>('team');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setBoards((await listWhiteboards({ q: query.trim() || undefined })).boards);
      setError('');
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setRefreshing(false);
    }
  }, [query]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  // Ze spotkania / eventu: tablica tego spotkania/eventu (istniejąca albo nowa) od razu na pełnym ekranie.
  const meetingId = route.params?.meetingId as string | undefined;
  const eventId = route.params?.eventId as string | undefined;
  useEffect(() => {
    if (!meetingId && !eventId) return;
    createWhiteboard({ meetingId, eventId, reuse: true })
      .then(({ id }) => navigation.navigate('Whiteboard', { id, title: route.params?.title }))
      .catch((cause: Error) => Alert.alert('Tablica', cause.message));
    navigation.setParams({ meetingId: undefined, eventId: undefined, title: undefined });
  }, [meetingId, eventId, navigation, route.params?.title]);

  const create = async () => {
    setBusy(true);
    try {
      const { id } = await createWhiteboard({ title: title.trim() || undefined, visibility });
      setCreating(false);
      setTitle('');
      navigation.navigate('Whiteboard', { id, title: title.trim() || 'Nowa tablica' });
    } catch (cause) {
      Alert.alert('Nowa tablica', (cause as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = (board: WhiteboardSummary) => {
    Alert.alert('Usunąć tablicę?', `„${board.title}” zniknie z list u wszystkich.`, [
      { text: 'Anuluj', style: 'cancel' },
      {
        text: 'Usuń', style: 'destructive', onPress: () => {
          archiveWhiteboard(board.id).then(() => setBoards((current) => (current || []).filter((item) => item.id !== board.id)))
            .catch((cause: Error) => Alert.alert('Tablica', cause.message));
        },
      },
    ]);
  };

  return (
    <View style={styles.container}>
      <View style={styles.toolbar}>
        <View style={styles.search}>
          <Feather name="search" size={16} color={colors.text.tertiary} />
          <TextInput value={query} onChangeText={setQuery} onSubmitEditing={() => void load()} placeholder="Szukaj tablicy…"
            placeholderTextColor={colors.text.tertiary} style={styles.searchInput} returnKeyType="search" />
        </View>
        <TouchableOpacity style={styles.add} onPress={() => setCreating(true)} accessibilityLabel="Nowa tablica">
          <Feather name="plus" size={18} color="#1c1f33" /><Text style={styles.addText}>Nowa</Text>
        </TouchableOpacity>
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!boards ? <ActivityIndicator style={{ marginTop: spacing.xl }} color={colors.primary.gold} /> : (
        <FlatList
          data={boards}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: spacing.md, gap: spacing.sm }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} tintColor={colors.primary.gold} />}
          ListEmptyComponent={<Text style={styles.empty}>Nie ma jeszcze tablic. Utwórz pierwszą przyciskiem „Nowa”.</Text>}
          renderItem={({ item }) => (
            <TouchableOpacity style={styles.card} onPress={() => navigation.navigate('Whiteboard', { id: item.id, title: item.title })}
              onLongPress={item.mine ? () => remove(item) : undefined}>
              <View style={styles.cardHead}>
                <Feather name="edit-3" size={18} color={colors.primary.gold} />
                <Text style={styles.cardTitle} numberOfLines={1}>{item.title}</Text>
                <Feather name={item.visibility === 'private' ? 'lock' : 'users'} size={14} color={colors.text.tertiary} />
              </View>
              {item.meeting ? <Text style={styles.link} numberOfLines={1}>Spotkanie: {item.meeting.title}{item.meeting.start ? ` · ${whiteboardWhen(item.meeting.start)}` : ''}</Text> : null}
              {item.event ? <Text style={styles.link} numberOfLines={1}>Event: {item.event.name}</Text> : null}
              <Text style={styles.meta}>{item.elements} el. · {whiteboardWhen(item.updatedAt)}{item.updatedBy ? ` · ${item.updatedBy}` : ''}</Text>
            </TouchableOpacity>
          )}
        />
      )}

      <Modal visible={creating} transparent animationType="fade" onRequestClose={() => setCreating(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Nowa tablica</Text>
            <TextInput value={title} onChangeText={setTitle} placeholder="Nazwa tablicy" placeholderTextColor={colors.text.tertiary}
              style={styles.input} maxLength={160} autoFocus />
            <View style={styles.row}>
              {(['team', 'private'] as const).map((value) => (
                <TouchableOpacity key={value} onPress={() => setVisibility(value)} style={[styles.choice, visibility === value && styles.choiceOn]}>
                  <Text style={styles.choiceTitle}>{value === 'team' ? 'Zespołu' : 'Prywatna'}</Text>
                  <Text style={styles.choiceHint}>{value === 'team' ? 'Każdy pracownik' : 'Ty i uczestnicy spotkania'}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={styles.row}>
              <TouchableOpacity style={styles.cancel} onPress={() => setCreating(false)}><Text style={styles.cancelText}>Anuluj</Text></TouchableOpacity>
              <TouchableOpacity style={styles.add} onPress={() => void create()} disabled={busy}>
                {busy ? <ActivityIndicator color="#1c1f33" /> : <Text style={styles.addText}>Utwórz i otwórz</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background.primary },
  toolbar: { flexDirection: 'row', gap: spacing.sm, padding: spacing.md, paddingBottom: 0 },
  search: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, borderRadius: borderRadius.md, backgroundColor: colors.background.tertiary },
  searchInput: { flex: 1, color: colors.text.primary, paddingVertical: spacing.sm, fontSize: typography.fontSizes.sm },
  add: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: borderRadius.md, backgroundColor: colors.primary.gold },
  addText: { color: '#1c1f33', fontSize: typography.fontSizes.sm, fontWeight: '600' },
  error: { color: colors.status.error, paddingHorizontal: spacing.md, paddingTop: spacing.sm },
  empty: { color: colors.text.secondary, textAlign: 'center', marginTop: spacing.xl },
  card: { padding: spacing.md, borderRadius: borderRadius.lg, backgroundColor: colors.background.tertiary, gap: 4 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  cardTitle: { flex: 1, color: colors.text.primary, fontSize: typography.fontSizes.md },
  link: { color: colors.primary.gold, fontSize: typography.fontSizes.xs },
  meta: { color: colors.text.tertiary, fontSize: typography.fontSizes.xs },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: spacing.lg },
  sheet: { alignSelf: 'center', width: '100%', maxWidth: 480, padding: spacing.lg, gap: spacing.md, borderRadius: borderRadius.xl, backgroundColor: colors.background.elevated },
  sheetTitle: { color: colors.text.primary, fontSize: typography.fontSizes.lg },
  input: { color: colors.text.primary, backgroundColor: colors.background.tertiary, borderRadius: borderRadius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  row: { flexDirection: 'row', gap: spacing.sm, justifyContent: 'flex-end' },
  choice: { flex: 1, padding: spacing.sm, borderRadius: borderRadius.md, borderWidth: 1, borderColor: 'rgba(211,187,115,0.2)' },
  choiceOn: { borderColor: colors.primary.gold, backgroundColor: 'rgba(211,187,115,0.12)' },
  choiceTitle: { color: colors.text.primary, fontSize: typography.fontSizes.sm },
  choiceHint: { color: colors.text.tertiary, fontSize: typography.fontSizes.xs },
  cancel: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  cancelText: { color: colors.text.secondary },
});
