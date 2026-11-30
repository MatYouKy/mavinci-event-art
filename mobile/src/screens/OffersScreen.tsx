import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, FlatList, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';

import { Chip, NoticeScope, SelectList, Sheet, SmallButton, useNotice } from '../components/Inquiries/InquiryKit';
import { useAuth } from '../contexts/AuthContext';
import { hasPermission } from '../lib/permissions';
import {
  money, offerDay, offerMatches, offerStatus, offersList, wizardEvents, type OfferListItem, type WizardEvent,
} from '../lib/offersApi';
import { colors, glow, shade, spacing, tone, withAlpha } from '../theme';

/*
 * Dział „Oferty” w telefonie i na tablecie — 1:1 z listą ofert w CRM (`/crm/offers`) i na Macu (`OffersView`): liczniki
 * (wszystkie, szkice, wysłane, zaakceptowane, łączna wartość), wyszukiwanie po ofercie, kliencie, kontakcie, e-mailu
 * i telefonie, filtr statusu, lista z kwotami, klientem, eventem i datami. Dotknięcie — strona oferty (`Offer`).
 * „Nowa oferta” — najpierw wybór eventu (`wizardEvents`), potem kreator oferty (`OfferWizard`).
 */

const FILTERS = [
  { id: 'all', label: 'Wszystkie statusy' }, { id: 'draft', label: 'Szkice' }, { id: 'sent', label: 'Wysłane' },
  { id: 'accepted', label: 'Zaakceptowane' }, { id: 'rejected', label: 'Odrzucone' }, { id: 'expired', label: 'Wygasłe' },
];

export default function OffersScreen() {
  const navigation = useNavigation<any>();
  const { employee } = useAuth();
  const { width } = useWindowDimensions();
  const wide = width >= 760;
  const notice = useNotice();
  const [offers, setOffers] = useState<OfferListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [picking, setPicking] = useState(false);
  const version = useRef(0);

  const canCreate = (hasPermission(employee, 'offers_view') || hasPermission(employee, 'offers_manage'))
    && ['offers_manage', 'events_manage', 'events_create'].some((scope) => hasPermission(employee, scope));

  const load = useCallback(async (pull = false) => {
    const current = ++version.current;
    if (pull) setRefreshing(true);
    try {
      const reply = await offersList();
      if (current !== version.current) return;
      setOffers(reply.offers);
      setError(null);
    } catch (cause) {
      if (current === version.current) setError(cause instanceof Error ? cause.message : 'Nie udało się pobrać ofert.');
    } finally {
      if (current === version.current) setRefreshing(false);
    }
  }, []);
  // Wejście na ekran i powrót ze strony oferty albo kreatora — świeża lista.
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const rows = useMemo(() => (offers || []).filter((item) => (status === 'all' || item.status === status) && offerMatches(item, search)), [offers, status, search]);
  const all = offers || [];
  const stats = [
    { label: 'Wszystkie', value: String(all.length), icon: 'file-text' as const },
    { label: 'Szkice', value: String(all.filter((item) => item.status === 'draft').length), icon: 'edit-3' as const },
    { label: 'Wysłane', value: String(all.filter((item) => item.status === 'sent').length), icon: 'send' as const },
    { label: 'Zaakceptowane', value: String(all.filter((item) => item.status === 'accepted').length), icon: 'check-circle' as const },
    { label: 'Łączna wartość', value: money(all.reduce((sum, item) => sum + item.totalAmount, 0)), icon: 'dollar-sign' as const },
  ];

  const renderItem = ({ item }: { item: OfferListItem }) => {
    const state = offerStatus(item.status);
    const color = tone(state.color);
    return (
      <TouchableOpacity onPress={() => navigation.navigate('Offer', { offerId: item.id })} style={[styles.row, wide && styles.rowWide]}
        accessibilityRole="button" accessibilityLabel={`Oferta ${item.number || 'bez numeru'}, ${state.label}, ${money(item.gross)} brutto`}>
        <View style={[styles.icon, { backgroundColor: withAlpha(color, 0.15) }]}><Feather name="file-text" size={20} color={color} /></View>
        <View style={styles.flex}>
          <View style={styles.rowHead}>
            <Text style={styles.number} numberOfLines={1}>{item.number || 'Brak numeru'}</Text>
            {item.seller ? <Text style={styles.sellerBadge}>Sprzedawca</Text> : null}
            <View style={styles.status}>
              <View style={[styles.dot, { backgroundColor: color }]} />
              <Text style={styles.statusText}>{state.label}</Text>
            </View>
          </View>
          {item.title || item.eventName ? <Text style={styles.title} numberOfLines={1}>{item.title || item.eventName}</Text> : null}
          <Text style={styles.client} numberOfLines={1}>{item.client || 'Brak klienta'}</Text>
          <View style={styles.meta}>
            <Text style={styles.gross}>{money(item.gross)} brutto</Text>
            <Text style={styles.muted}>{money(item.net)} netto</Text>
            {item.eventDate ? <Text style={styles.muted}>Event: {offerDay(item.eventDate)}</Text> : null}
            <Text style={styles.muted}>Ważna do: {offerDay(item.validUntil)}</Text>
            <Text style={styles.muted}>Utworzona: {offerDay(item.createdAt)}{item.creator ? ` · ${item.creator}` : ''}</Text>
          </View>
        </View>
        <Feather name="chevron-right" size={20} color={colors.text.tertiary} />
      </TouchableOpacity>
    );
  };

  const header = (
    <View style={styles.header}>
      <View style={styles.searchRow}>
        <View style={styles.search}>
          <Feather name="search" size={16} color={colors.text.tertiary} />
          <TextInput value={search} onChangeText={setSearch} style={styles.searchInput} placeholder="Szukaj oferty, klienta, e-maila, telefonu…"
            placeholderTextColor={colors.text.tertiary} autoCorrect={false} />
          {search ? <TouchableOpacity onPress={() => setSearch('')} hitSlop={10}><Feather name="x" size={16} color={colors.text.tertiary} /></TouchableOpacity> : null}
        </View>
        {canCreate ? (
          <TouchableOpacity onPress={() => setPicking(true)} style={styles.newButton} accessibilityRole="button" accessibilityLabel="Nowa oferta">
            <Feather name="plus" size={18} color={colors.background.primary} />
            <Text style={styles.newButtonText}>Nowa oferta</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.stats}>
        {stats.map((stat) => (
          <View key={stat.label} style={styles.stat}>
            <Feather name={stat.icon} size={16} color={colors.primary.gold} />
            <View>
              <Text style={styles.statValue}>{stat.value}</Text>
              <Text style={styles.statLabel}>{stat.label}</Text>
            </View>
          </View>
        ))}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        {FILTERS.map((filter) => <Chip key={filter.id} label={filter.label} active={status === filter.id} onPress={() => setStatus(filter.id)} />)}
      </ScrollView>
      {notice.scope.toast?.error ? <Text style={styles.error}>{notice.scope.toast.text}</Text> : null}
    </View>
  );

  return (
    <View style={styles.screen}>
      {offers === null ? (
        <View style={styles.center}>
          {error ? (
            <>
              <Feather name="alert-circle" size={28} color={colors.status.error} />
              <Text style={[styles.muted, styles.centerText]}>{error}</Text>
              <SmallButton label="Spróbuj ponownie" icon="refresh-cw" primary onPress={() => void load()} />
            </>
          ) : <ActivityIndicator color={colors.primary.gold} size="large" />}
        </View>
      ) : (
        <FlatList data={rows} keyExtractor={(item) => item.id} renderItem={renderItem} ListHeaderComponent={header}
          contentContainerStyle={[styles.content, wide && styles.contentWide]} keyboardShouldPersistTaps="handled"
          ItemSeparatorComponent={() => <View style={styles.separator} />} initialNumToRender={20} windowSize={11}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.primary.gold} />}
          ListEmptyComponent={(
            <View style={styles.empty}>
              <Feather name="file-text" size={28} color={colors.text.tertiary} />
              <Text style={styles.muted}>{search || status !== 'all' ? 'Brak ofert dla tych filtrów.' : 'Brak ofert.'}</Text>
            </View>
          )} />
      )}
      <NoticeScope value={notice.scope}>
        <EventPicker visible={picking} notice={notice} onClose={() => setPicking(false)} onPick={(event) => {
          setPicking(false);
          navigation.navigate('OfferWizard', { eventId: event.id, eventName: event.name });
        }} />
      </NoticeScope>
      {notice.overlay}
    </View>
  );
}

/** „Wybierz event dla oferty” — jak pierwszy krok „Nowej oferty” na Macu (`wizardEvents`). */
function EventPicker({ visible, notice, onClose, onPick }: {
  visible: boolean; notice: ReturnType<typeof useNotice>; onClose: () => void; onPick: (event: WizardEvent) => void;
}) {
  const [events, setEvents] = useState<WizardEvent[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const load = useCallback(() => {
    setEvents(null);
    setFailed(null);
    wizardEvents().then(setEvents).catch((cause) => setFailed(cause instanceof Error ? cause.message : 'Nie udało się pobrać eventów.'));
  }, []);
  React.useEffect(() => { if (visible) load(); }, [visible, load]);
  return (
    <Sheet visible={visible} title="Wybierz event dla oferty" subtitle="Oferta należy do eventu — klient, termin i miejsce uzupełnią się same." width={640}
      onClose={onClose} footer={<SmallButton label="Anuluj" icon="x" onPress={onClose} />}>
      {failed ? (
        <View style={styles.gapSm}>
          <Text style={styles.error}>{failed}</Text>
          <View style={styles.rowWrap}><SmallButton label="Spróbuj ponownie" icon="refresh-cw" onPress={load} /></View>
        </View>
      ) : !events ? <ActivityIndicator color={colors.primary.gold} /> : events.length ? (
        <SelectList searchable maxHeight={460} selected={[]} emptyText="Brak pasujących eventów"
          options={events.map((event) => ({ id: event.id, label: event.name || 'Event bez nazwy', detail: [offerDay(event.date), event.client].filter(Boolean).join(' · ') }))}
          onToggle={(id) => { const event = events.find((entry) => entry.id === id); if (event) onPick(event); }} />
      ) : <Text style={styles.muted}>Brak dostępnych eventów. Utwórz event, aby móc dodać ofertę.</Text>}
      {notice.busy ? <ActivityIndicator color={colors.primary.gold} /> : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background.primary },
  flex: { flex: 1 },
  gapSm: { gap: spacing.sm },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  centerText: { textAlign: 'center' },
  content: { padding: spacing.md, paddingBottom: spacing.xl },
  contentWide: { paddingHorizontal: spacing.xl },
  header: { gap: spacing.sm, marginBottom: spacing.sm },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  search: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 46, paddingHorizontal: spacing.md, borderRadius: 12,
    backgroundColor: colors.background.secondary,
  },
  searchInput: { flex: 1, minHeight: 44, color: colors.text.primary, fontSize: 15 },
  newButton: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 46, paddingHorizontal: 16, borderRadius: 12, backgroundColor: colors.primary.gold },
  newButtonText: { color: colors.background.primary, fontSize: 15, fontWeight: '600' },
  stats: { gap: spacing.sm },
  stat: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 132, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12,
    backgroundColor: shade(0.18), borderWidth: 1, borderColor: colors.border.default,
  },
  statValue: { color: colors.text.primary, fontSize: 17, fontWeight: '600' },
  statLabel: { color: colors.text.tertiary, fontSize: 12 },
  filters: { gap: spacing.xs },
  separator: { height: spacing.sm },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, minHeight: 76, borderRadius: 12,
    backgroundColor: colors.background.tertiary, borderWidth: 1, borderColor: colors.border.default,
  },
  rowWide: { width: '100%', maxWidth: 1100, alignSelf: 'center' },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  number: { flexShrink: 1, color: colors.text.primary, fontSize: 15, fontWeight: '600' },
  sellerBadge: { color: colors.primary.gold, fontSize: 11, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 999, backgroundColor: glow(0.08) },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 'auto', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: glow(0.06) },
  dot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { color: colors.text.secondary, fontSize: 12 },
  title: { color: colors.text.primary, fontSize: 14, marginTop: 2 },
  client: { color: colors.text.secondary, fontSize: 13, marginTop: 2 },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 12, rowGap: 2, marginTop: 4 },
  gross: { color: colors.primary.gold, fontSize: 15, fontWeight: '600' },
  muted: { color: colors.text.tertiary, fontSize: 13 },
  error: { color: colors.status.error, fontSize: 13 },
  empty: { alignItems: 'center', gap: 8, padding: 40 },
});
