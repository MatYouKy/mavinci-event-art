import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';

import { SmallButton, useNotice } from '../../Inquiries/InquiryKit';
import { useAuth } from '../../../contexts/AuthContext';
import { eventCardTab } from '../../../lib/eventCardApi';
import { amount } from '../../../lib/offerWizardApi';
import { hasPermission } from '../../../lib/permissions';
import { openInCrmWeb } from '../../../navigation/navigationRef';
import { colors, glow, spacing, tone, typography, withAlpha } from '../../../theme';

/*
 * Zakładka „Oferty” karty eventu w telefonie i na tablecie — 1:1 z zakładką „Oferta” w CRM (`EventTabOffer`) i na Macu
 * (`EventOfferTab`), przez to samo API karty (`op=tab&tab=offer`, `tabAction delete`): oferty eventu z wartościami brutto /
 * netto, statusem, klientem i datami; „Nowa oferta” — kreator oferty w aplikacji (`OfferWizard`; bez dostępu do modułu
 * Oferty — kreator w CRM); dotknięcie oferty — strona oferty (`Offer`: PDF, założenia z AI, akceptacja rabatu, wysyłka
 * z „Redaguj AI”, status, usuwanie), „Wyślij ofertę” przy statusie eventu „Oferta do wysłania” — strona pierwszego szkicu
 * z otwartym oknem wysyłki. Rezerwacja sprzętu i szablony — w CRM.
 */

type OfferRow = {
  id: string; number: string | null; status: string; client: string; gross: number; net: number;
  validUntil: string | null; createdAt: string | null; updatedAt: string | null; notes: string | null;
};
type OfferTabData = { isAdmin: boolean; eventStatus: string; offers: OfferRow[] };

const STATUS: Record<string, { label: string; color: string }> = {
  draft: { label: 'Szkic', color: '#9ca3af' },
  sent: { label: 'Wysłana', color: '#60a5fa' },
  accepted: { label: 'Zaakceptowana', color: '#4ade80' },
  rejected: { label: 'Odrzucona', color: '#f87171' },
  expired: { label: 'Wygasła', color: '#facc15' },
};
const statusOf = (status: string) => STATUS[status] ?? { label: 'Nieznany', color: '#facc15' };
const day = (value: string | null) => {
  if (!value) return '—';
  const time = Date.parse(value);
  if (Number.isFinite(time) && value.length > 10) {
    return new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(time));
  }
  const [year, month, date] = value.slice(0, 10).split('-');
  return year && month && date ? `${date}.${month}.${year}` : value;
};
const count = (value: number) => `${value} ${value === 1 ? 'oferta' : value % 10 >= 2 && value % 10 <= 4 && (value % 100 < 12 || value % 100 > 14) ? 'oferty' : 'ofert'}`;

export function OffersTab({ eventId, eventName, refreshKey, onChanged }: { eventId: string; eventName?: string; refreshKey?: number; onChanged?: () => void }) {
  const navigation = useNavigation<any>();
  const { employee } = useAuth();
  const [state, setState] = useState<{ eventId: string; data: OfferTabData } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const notice = useNotice();
  const version = useRef(0);

  /** Kreator w aplikacji korzysta z modułu Oferty (jak na Macu); tworzenie — oferty, prowadzenie albo tworzenie eventów. */
  const canWizard = hasPermission(employee, 'offers_view') || hasPermission(employee, 'offers_manage');
  const canCreate = ['offers_manage', 'events_manage', 'events_create'].some((scope) => hasPermission(employee, scope));

  const load = useCallback(async () => {
    const current = ++version.current;
    try {
      const data = await eventCardTab<OfferTabData>(eventId, 'offer');
      if (current !== version.current) return;
      setState({ eventId, data });
      setError(null);
    } catch (cause) {
      if (current === version.current) setError(cause instanceof Error ? cause.message : 'Nie udało się pobrać ofert.');
    }
  }, [eventId]);

  useEffect(() => { void load(); }, [load]);
  const lastRefresh = useRef(refreshKey);
  useEffect(() => {
    if (refreshKey === lastRefresh.current) return;
    lastRefresh.current = refreshKey;
    void load();
  }, [refreshKey, load]);
  // Powrót z kreatora albo ze strony oferty (status, wysyłka, usunięcie) — świeża lista i karta eventu.
  const changedRef = useRef(onChanged);
  changedRef.current = onChanged;
  const focused = useRef(false);
  useFocusEffect(useCallback(() => {
    if (focused.current) {
      void load();
      changedRef.current?.();
    }
    focused.current = true;
  }, [load]));

  const newOffer = () => {
    if (!canWizard) {
      openInCrmWeb(`/crm/events/${eventId}?tab=offer`);
      return;
    }
    navigation.navigate('OfferWizard', { eventId, eventName });
  };

  const data = state?.eventId === eventId ? state.data : null;

  if (!data) {
    return (
      <View style={styles.centered}>
        {error ? (
          <>
            <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text>
            <SmallButton label="Spróbuj ponownie" icon="refresh-cw" onPress={() => void load()} />
          </>
        ) : <ActivityIndicator color={colors.primary.gold} />}
      </View>
    );
  }

  const firstDraft = data.offers.find((offer) => offer.status === 'draft') ?? null;
  const open = (offer: OfferRow, send = false) => {
    if (!canWizard) {
      openInCrmWeb(`/crm/offers/${offer.id}`);
      return;
    }
    navigation.navigate('Offer', send ? { offerId: offer.id, send: true } : { offerId: offer.id });
  };

  const sendFirstDraft = () => {
    if (!firstDraft) {
      notice.notify('Brak oferty do wysłania', true);
      return;
    }
    open(firstDraft, true);
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.heading}>Oferty</Text>
          <Text style={styles.description}>{count(data.offers.length)}</Text>
        </View>
        {data.offers.length && data.eventStatus === 'offer_to_send' ? (
          <SmallButton label="Wyślij ofertę" icon="send" onPress={sendFirstDraft} />
        ) : null}
        {canCreate ? <SmallButton label="Nowa oferta" icon="plus" primary onPress={newOffer} /> : null}
      </View>
      {canCreate && !canWizard ? <Text style={styles.muted}>Kreator oferty otworzy się w CRM (brak dostępu do modułu Oferty).</Text> : null}

      {notice.scope.toast ? (
        <View style={[styles.banner, notice.scope.toast.error ? styles.bannerError : styles.bannerOk]} accessibilityLiveRegion="polite">
          <Feather name={notice.scope.toast.error ? 'alert-circle' : 'check-circle'} size={15} color={notice.scope.toast.error ? colors.status.error : colors.status.success} />
          <Text style={styles.bannerText}>{notice.scope.toast.text}</Text>
        </View>
      ) : null}

      {data.offers.length ? data.offers.map((offer, index) => {
        const status = statusOf(offer.status);
        return (
          <TouchableOpacity key={offer.id} onPress={() => open(offer)} style={styles.row}
            accessibilityRole="button" accessibilityLabel={`Oferta ${offer.number || 'bez numeru'}, ${status.label}, ${amount(offer.gross)} zł brutto`}>
            <View style={[styles.icon, { backgroundColor: withAlpha(tone(status.color), 0.15) }]}>
              <Feather name="file-text" size={20} color={tone(status.color)} />
            </View>
            <View style={styles.flex}>
              <View style={styles.rowHead}>
                <Text style={styles.number} numberOfLines={1}>{index + 1}. {offer.number || 'Brak numeru'}</Text>
                <View style={styles.status}>
                  <View style={[styles.dot, { backgroundColor: tone(status.color) }]} />
                  <Text style={styles.statusText}>{status.label}</Text>
                </View>
              </View>
              <Text style={styles.client} numberOfLines={1}>{offer.client}</Text>
              <View style={styles.meta}>
                <Text style={styles.gross}>{amount(offer.gross)} zł brutto</Text>
                <Text style={styles.muted}>{amount(offer.net)} zł netto</Text>
                <Text style={styles.muted}>Ważna do: {day(offer.validUntil)}</Text>
                <Text style={styles.muted}>Zmieniona: {day(offer.updatedAt ?? offer.createdAt)}</Text>
              </View>
              {offer.notes ? <Text style={styles.muted} numberOfLines={2}>{offer.notes}</Text> : null}
            </View>
            <Feather name="chevron-right" size={20} color={colors.text.tertiary} />
          </TouchableOpacity>
        );
      }) : (
        <View style={styles.empty}>
          <Feather name="dollar-sign" size={28} color={colors.text.tertiary} />
          <Text style={styles.emptyTitle}>Brak ofert dla tego eventu</Text>
          <Text style={styles.muted}>{canWizard ? 'Utwórz ofertę kreatorem: klient, produkty i cena.' : 'Kreator oferty otwiera się w CRM.'}</Text>
          {canCreate ? <SmallButton label="Utwórz pierwszą ofertę" icon="plus" primary onPress={newOffer} /> : null}
        </View>
      )}

    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: spacing.md, gap: 12 },
  centered: { padding: 40, alignItems: 'center', gap: 10 },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  headerText: { flex: 1, minWidth: 140 },
  heading: { fontFamily: typography.fontFamilies.heading, textTransform: 'uppercase', fontSize: 16, fontWeight: '400', color: colors.text.primary },
  description: { marginTop: 4, fontSize: 12, color: colors.text.tertiary },
  muted: { color: colors.text.tertiary, fontSize: 13 },
  errorText: { color: colors.status.error, fontSize: 14, textAlign: 'center' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10 },
  bannerError: { backgroundColor: 'rgba(239,68,68,0.12)' },
  bannerOk: { backgroundColor: 'rgba(34,197,94,0.12)' },
  bannerText: { flex: 1, color: colors.text.primary, fontSize: 13 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, minHeight: 72, borderRadius: 12,
    backgroundColor: colors.background.tertiary, borderWidth: 1, borderColor: colors.border.default,
  },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  number: { flex: 1, color: colors.text.primary, fontSize: 15, fontWeight: '600' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: glow(0.06) },
  dot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { color: colors.text.secondary, fontSize: 12 },
  client: { color: colors.text.secondary, fontSize: 13, marginTop: 2 },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 12, rowGap: 2, marginTop: 4 },
  gross: { color: colors.primary.gold, fontSize: 15, fontWeight: '600' },
  empty: { alignItems: 'center', gap: 8, padding: 32, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border.default },
  emptyTitle: { color: colors.text.primary, fontSize: 15, fontWeight: '600' },
});
