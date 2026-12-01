import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Image, Linking, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';

import { NoticeScope, Segmented, SelectList, Sheet, SmallButton, kit, useNotice } from '../components/Inquiries/InquiryKit';
import { OfferAssumptionsEditor } from '../components/Offers/OfferAssumptionsEditor';
import { OfferResultPanel } from '../components/Offers/OfferResultPanel';
import ReorderableList from '../components/ReorderableList';
import { useContentWidth } from '../hooks/useTabletLayout';
import { openPdf } from '../lib/driveApi';
import {
  MANUAL_OFFER_STATUSES, deleteOffer, deleteOfferItem, money, offerDay, offerDayTime, offerDetail, offerStatus, reorderOfferItems, saveOfferDiscount,
  saveOfferDiscountDisplay, setOfferStatus, type OfferDetail, type OfferItemView,
} from '../lib/offersApi';
import { navigateToEvent, navigateToInquiry, openInCrmWeb } from '../navigation/navigationRef';
import { colors, glow, shade, spacing, tone, typography, withAlpha } from '../theme';

/*
 * Strona oferty w telefonie i na tablecie — 1:1 ze stroną oferty w CRM (`/crm/offers/[id]`) i na Macu (`OfferPageView`):
 * nagłówek (numer, źródło, tytuł, status), dokument (PDF, akceptacja rabatu, wysyłka e-mailem z „Redaguj AI”), informacje
 * podstawowe (klient i kontakt, event, termin, miejsce, liczba osób, wycena, okładka, notatki), założenia eventu (trzy karty
 * do PDF jedna pod drugą i cel z „Zaproponuj z AI”), pozycje z dodatkami, podsumowanie (netto, brutto, VAT, rabaty), kontekst
 * zapytania, historia zmian, zmiana statusu i usuwanie. Pozycje: dodawanie i edycja (`OfferItem`), usuwanie, kolejność —
 * przeciąganie za uchwyt ≡ (`ReorderableList`); rabat całej oferty (kwota, procent albo cena docelowa) i sposób pokazania rabatu
 * w PDF. Na tablecie dwie kolumny 6 : 4 (szerokość treści bez paska menu). Po kreatorze (`created`) PDF generuje się
 * od razu; „Wyślij ofertę” z karty eventu (`send`) otwiera okno wysyłki. Serwer: `/bridge/native/v1/offers` (`lib/offersApi.ts`).
 */

export type OfferRouteParams = { offerId: string; created?: boolean; message?: string; notReady?: number; send?: boolean };

export default function OfferScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<RouteProp<{ Offer: OfferRouteParams }, 'Offer'>>();
  const { offerId, created = false, message, notReady = 0, send = false } = route.params;
  // Dwie kolumny 6 : 4 od szerokości treści (bez stałego paska menu tabletu w poziomie): iPad mini w poziomie — tak,
  // iPad w pionie (do 834 pkt) — jedna kolumna.
  const wide = useContentWidth() >= 850;
  const notice = useNotice();
  const [detail, setDetail] = useState<OfferDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [panelKey, setPanelKey] = useState(0);
  const [statusOpen, setStatusOpen] = useState(false);
  const [assumptions, setAssumptions] = useState<'edit' | 'ai' | null>(null);
  const [allHistory, setAllHistory] = useState(false);
  const [openItems, setOpenItems] = useState<Record<string, boolean>>({});
  const [dragging, setDragging] = useState(false);
  const version = useRef(0);

  const load = useCallback(async (pull = false) => {
    const current = ++version.current;
    if (pull) setRefreshing(true);
    try {
      const next = await offerDetail(offerId);
      if (current !== version.current) return;
      setDetail(next);
      setError(null);
      navigation.setOptions({ title: `Oferta ${next.offer.number}`.toLocaleUpperCase('pl-PL') });
    } catch (cause) {
      if (current === version.current) setError(cause instanceof Error ? cause.message : 'Nie udało się pobrać oferty.');
    } finally {
      if (current === version.current) setRefreshing(false);
    }
  }, [offerId, navigation]);
  useEffect(() => { void load(); }, [load]);
  // Powrót z dodawania lub edycji pozycji — odświeżona oferta i dokument (PDF po zmianie jest nieaktualny).
  const focused = useRef(false);
  const [discountOpen, setDiscountOpen] = useState(false);
  const [discountMode, setDiscountMode] = useState<'amount' | 'percent' | 'target'>('amount');
  const [discountValue, setDiscountValue] = useState('');
  useFocusEffect(useCallback(() => {
    if (focused.current) {
      void load();
      setPanelKey((value) => value + 1);
    }
    focused.current = true;
  }, [load]));

  const applyDetail = (next: OfferDetail) => {
    version.current += 1;
    setDetail(next);
    // Zmiana treści (założenia, status) — panel dokumentu sprawdza PDF od nowa (nieaktualny po zmianie).
    setPanelKey((value) => value + 1);
  };

  if (!detail) {
    return (
      <View style={[styles.screen, styles.center]}>
        {error ? (
          <>
            <Feather name="alert-circle" size={28} color={colors.status.error} />
            <Text style={[styles.muted, styles.centerText]}>{error}</Text>
            <View style={styles.rowWrap}>
              <SmallButton label="Spróbuj ponownie" icon="refresh-cw" primary onPress={() => void load()} />
              <SmallButton label="Otwórz w CRM" icon="external-link" onPress={() => openInCrmWeb(`/crm/offers/${offerId}`)} />
            </View>
          </>
        ) : <ActivityIndicator color={colors.primary.gold} size="large" />}
        {notice.overlay}
      </View>
    );
  }

  const { offer, basic } = detail;
  const state = offerStatus(offer.status);
  const canChangeStatus = detail.canManage && !offer.seller && offer.status !== 'accepted';
  const canDelete = detail.canManage && !offer.seller;
  const canEdit = detail.canEdit;

  const changeStatus = async (status: string) => {
    setStatusOpen(false);
    if (status === offer.status) return;
    const next = await notice.run('Zmieniam status…', () => setOfferStatus(offerId, status), `Status oferty: ${offerStatus(status).label}`);
    if (next) applyDetail(next);
  };

  const remove = () => {
    Alert.alert('Usunąć ofertę?', `Oferta ${offer.number} zostanie usunięta razem z pozycjami. Tej operacji nie można cofnąć.`, [
      { text: 'Anuluj', style: 'cancel' },
      {
        text: 'Usuń', style: 'destructive', onPress: () => void (async () => {
          const done = await notice.run('Usuwanie oferty…', () => deleteOffer(offerId));
          if (done) navigation.goBack();
        })(),
      },
    ]);
  };

  const info = (icon: React.ComponentProps<typeof Feather>['name'], label: string, value: React.ReactNode) => (
    <View style={styles.infoRow} key={label}>
      <Feather name={icon} size={16} color={colors.primary.gold} style={styles.infoIcon} />
      <View style={styles.flex}>
        <Text style={styles.label}>{label}</Text>
        {typeof value === 'string' ? <Text style={styles.value}>{value}</Text> : value}
      </View>
    </View>
  );

  const header = (
    <View style={styles.card}>
      <View style={styles.headRow}>
        <View style={styles.flex}>
          <View style={styles.rowWrap}>
            <Text style={styles.heading}>Oferta {offer.number}</Text>
            {detail.source ? <Text style={styles.badge}>{detail.source.kind === 'event' ? 'Event' : 'Zapytanie'}</Text> : null}
            {offer.seller ? <Text style={styles.badge}>Sprzedawca</Text> : null}
          </View>
          <Text style={styles.value} numberOfLines={2}>{offer.title}</Text>
        </View>
        <TouchableOpacity onPress={() => canChangeStatus && setStatusOpen(true)} disabled={!canChangeStatus} accessibilityRole="button"
          accessibilityLabel={`Status: ${state.label}${canChangeStatus ? '. Zmień status' : ''}`}
          style={[styles.status, { borderColor: withAlpha(tone(state.color), 0.5) }]}>
          <View style={[styles.dot, { backgroundColor: tone(state.color) }]} />
          <Text style={styles.statusText}>{state.label}</Text>
          {canChangeStatus ? <Feather name="chevron-down" size={14} color={colors.text.tertiary} /> : null}
        </TouchableOpacity>
      </View>
      <View style={styles.totals}>
        <Text style={styles.gross}>{money(basic.totals.gross)} brutto</Text>
        <Text style={styles.muted}>{money(basic.totals.net)} netto · VAT {basic.totals.taxPercent}%{basic.totals.discountAmount > 0 ? ` · rabat ${money(basic.totals.discountAmount)}` : ''}</Text>
      </View>
      <View style={styles.rowWrap}>
        {offer.eventId ? <SmallButton label="Event" icon="star" onPress={() => navigateToEvent(offer.eventId as string, 'offers')} /> : null}
        {detail.inquiry ? <SmallButton label="Zapytanie" icon="phone-call" onPress={() => navigateToInquiry(detail.inquiry!.id)} /> : null}
        <SmallButton label="Otwórz w CRM" icon="external-link" onPress={() => openInCrmWeb(`/crm/offers/${offerId}`)} />
        {canDelete ? <SmallButton label="Usuń" icon="trash-2" danger onPress={remove} /> : null}
      </View>
    </View>
  );

  const createdCard = created ? (
    <View style={[styles.card, styles.successCard]}>
      <View style={styles.rowCenter}>
        <Feather name="check-circle" size={22} color={colors.status.success} />
        <Text style={[styles.value, styles.flex]}>{message || 'Oferta utworzona'} — PDF generuje się od razu.</Text>
      </View>
      {notReady > 0 ? <Text style={styles.warning}>Produkty niegotowe do oferty: {notReady} — uzupełnij je w katalogu przed wysłaniem.</Text> : null}
      {canEdit ? (
        <View style={styles.rowWrap}>
          <SmallButton label="Założenia z AI" icon="zap" primary onPress={() => setAssumptions('ai')} />
          <Text style={[styles.muted, styles.flex]}>Uzupełnij trzy karty założeń i cel eventu do PDF — AI zaproponuje treść.</Text>
        </View>
      ) : null}
    </View>
  ) : null;

  const documentCard = (
    <View style={styles.card}>
      <Text style={styles.section}>Dokument i wysyłka</Text>
      {basic.lastGenerated ? <Text style={styles.muted}>Ostatni PDF: {basic.lastGenerated.name} · {offerDayTime(basic.lastGenerated.at)}</Text> : null}
      {detail.pdf.venueNote ? <Text style={styles.warning}>{detail.pdf.venueNote}</Text> : null}
      <OfferResultPanel key={panelKey} offerId={offerId} number={offer.number} notice={notice} autoGenerate={created && panelKey === 0} openEmail={send}
        onShowPdf={(url, title) => openPdf(navigation, url, title)} onChanged={() => void load()} />
    </View>
  );

  const basicCard = (
    <View style={styles.card}>
      <Text style={styles.section}>Informacje podstawowe</Text>
      {info(basic.clientType === 'individual' ? 'user' : 'briefcase', basic.clientType === 'individual' ? 'Klient indywidualny' : 'Klient', (
        <>
          <Text style={styles.value}>{basic.clientType === 'individual' ? basic.contactName || 'Brak klienta' : basic.organization || 'Brak organizacji'}</Text>
          {basic.legalName ? <Text style={styles.muted}>{basic.legalName}</Text> : null}
          {basic.clientType !== 'individual' && basic.contactName ? <Text style={styles.muted}>Osoba kontaktowa: {basic.contactName}</Text> : null}
          <View style={styles.rowWrap}>
            {basic.contactEmail ? (
              <TouchableOpacity onPress={() => void Linking.openURL(`mailto:${basic.contactEmail}`)} accessibilityRole="link"><Text style={styles.link}>{basic.contactEmail}</Text></TouchableOpacity>
            ) : null}
            {basic.contactPhone ? (
              <TouchableOpacity onPress={() => void Linking.openURL(`tel:${(basic.contactPhone || '').replace(/[^\d+]/g, '')}`)} accessibilityRole="link"><Text style={styles.link}>{basic.contactPhone}</Text></TouchableOpacity>
            ) : null}
          </View>
        </>
      ))}
      {info('star', 'Event', basic.eventLabel || '—')}
      {info('calendar', 'Termin', `${basic.start}${basic.end && basic.end !== 'Nie ustalono' ? ` – ${basic.end}` : ''}`)}
      {info('map-pin', 'Miejsce', basic.location || '—')}
      {info('users', 'Liczba osób', basic.audience.replace(/^Liczba osób:\s*/, ''))}
      {info('percent', 'Wycena', basic.calculation ? `${basic.pricingSource} — ${basic.calculation}` : basic.pricingSource)}
      {info('image', 'Okładka PDF', basic.hero)}
      {info('clock', 'Ważna do', offerDay(offer.validUntil))}
      {basic.notes ? info('file-text', 'Notatki', basic.notes) : null}
      {canEdit ? <Text style={styles.hint}>Zmiana klienta, terminu, miejsca i okładki — „Otwórz w CRM”.</Text> : null}
    </View>
  );

  const assumptionsCard = (
    <View style={styles.card}>
      <View style={styles.headRow}>
        <Text style={[styles.section, styles.flex]}>Założenia eventu</Text>
        {canEdit ? (
          <>
            <SmallButton label="Zaproponuj z AI" icon="zap" onPress={() => setAssumptions('ai')} />
            <SmallButton label="Edytuj" icon="edit-2" onPress={() => setAssumptions('edit')} />
          </>
        ) : null}
      </View>
      {detail.assumptions.items.length ? (
        <View style={styles.assumptions}>
          {detail.assumptions.items.map((item, index) => (
            <View key={`${item.key}-${index}`} style={styles.assumption}>
              <View style={styles.assumptionBadge}><Text style={styles.assumptionBadgeText}>{item.badge}</Text></View>
              <Text style={styles.value}>{item.label}</Text>
              {item.detail ? <Text style={styles.muted}>{item.detail}</Text> : null}
            </View>
          ))}
        </View>
      ) : detail.assumptions.legacy ? <Text style={styles.value}>{detail.assumptions.legacy}</Text>
        : <Text style={styles.muted}>Brak założeń — PDF pokaże stronę założeń bez treści. {canEdit ? 'Uzupełnij je albo poproś AI o propozycję.' : ''}</Text>}
      {detail.assumptions.goal ? (
        <>
          <Text style={styles.label}>Cel eventu</Text>
          <Text style={styles.value}>{detail.assumptions.goal}</Text>
        </>
      ) : null}
      {detail.assumptions.guestNote ? <Text style={styles.hint}>{detail.assumptions.guestNote}</Text> : null}
    </View>
  );

  const itemRow = (item: OfferItemView, handle: React.ReactNode) => {
    const open = openItems[item.id] === true;
    return (
      <View style={styles.item}>
        <View style={styles.itemHead}>
          {handle}
          {item.imageUrl ? <Image source={{ uri: item.imageUrl }} style={styles.thumb} resizeMode="cover" /> : (
            <View style={[styles.thumb, styles.thumbEmpty]}><Feather name="package" size={20} color={colors.text.tertiary} /></View>
          )}
          <View style={styles.flex}>
            <Text style={styles.itemName}>{item.name}</Text>
            {item.variantName ? <Text style={styles.accentSmall}>{item.variantName}</Text> : null}
            <Text style={styles.muted}>
              {item.quantity} {item.unit} × {item.days} {item.days === 1 ? 'dzień' : 'dni'} × {money(item.unitPrice)}
              {item.discountPercent > 0 ? ` · rabat ${item.discountPercent}%` : item.discountAmount > 0 ? ` · rabat ${money(item.discountAmount)}` : ''}
            </Text>
          </View>
          <View style={styles.itemTotals}>
            <Text style={styles.itemNet}>{money(item.net)}</Text>
            <Text style={styles.muted}>{money(item.gross)} brutto</Text>
          </View>
        </View>
        {item.description ? <Text style={styles.muted} numberOfLines={open ? undefined : 2}>{item.description}</Text> : null}
        {item.addons.length || (item.description && item.description.length > 120) ? (
          <TouchableOpacity onPress={() => setOpenItems((value) => ({ ...value, [item.id]: !open }))} accessibilityRole="button">
            <Text style={styles.link}>{open ? 'Zwiń' : item.addons.length ? `Pokaż dodatki (${item.addons.length}) i opis` : 'Pokaż cały opis'}</Text>
          </TouchableOpacity>
        ) : null}
        {open && item.addons.length ? (
          <View style={styles.addons}>
            {item.addons.map((addon) => (
              <View key={addon.id} style={styles.addon}>
                <Text style={[styles.value, styles.flex]}>{addon.name}</Text>
                <Text style={styles.muted}>{addon.quantity} {addon.unit} × {money(addon.unitPrice)}</Text>
                <Text style={styles.value}>{money(addon.subtotal)}</Text>
              </View>
            ))}
          </View>
        ) : null}
        {canEdit ? (
          <View style={styles.itemActions}>
            <View style={styles.flex} />
            <SmallButton label="Edytuj" icon="edit-2" onPress={() => navigation.navigate('OfferItem', { offerId, itemId: item.id })} />
            <SmallButton label="Usuń" icon="trash-2" danger onPress={() => removeItem(item)} />
          </View>
        ) : null}
      </View>
    );
  };

  /**
   * Przeciągnięcie pozycji za uchwyt ≡ z miejsca `from` na `to`: lista od razu w nowej kolejności, zapis
   * `reorder_offer_items` (serwer sprawdza, że nikt w międzyczasie nie zmienił kolejności); błąd — oferta od nowa z serwera.
   */
  const moveItem = async (from: number, to: number) => {
    const ids = detail.items.map((item) => item.id);
    if (from === to || from < 0 || to < 0 || from >= ids.length || to >= ids.length) return;
    const items = [...detail.items];
    const [moved] = items.splice(from, 1);
    items.splice(to, 0, moved);
    version.current += 1;
    setDetail({ ...detail, items });
    const reply = await notice.run('Zmieniam kolejność…', () => reorderOfferItems(offerId, items.map((item) => item.id), ids), 'Kolejność pozycji zapisana');
    if (reply) applyDetail(reply);
    else void load();
  };

  const removeItem = (item: OfferItemView) => {
    Alert.alert('Usunąć pozycję?', `„${item.name}” zniknie z oferty. Tej operacji nie można cofnąć.`, [
      { text: 'Anuluj', style: 'cancel' },
      {
        text: 'Usuń', style: 'destructive', onPress: () => void (async () => {
          const reply = await notice.run('Usuwanie pozycji…', () => deleteOfferItem(offerId, item.id), 'Pozycja usunięta');
          if (reply) applyDetail(reply);
        })(),
      },
    ]);
  };

  const discount = detail.summary.discount;
  const saveDiscount = async (mode: 'amount' | 'percent' | 'target', value: string) => {
    const reply = await notice.run('Zapisuję rabat…', () => saveOfferDiscount(offerId, mode, value.replace(/\s/g, '').replace(',', '.')), 'Rabat zapisany');
    if (!reply) return;
    applyDetail(reply);
    setDiscountOpen(false);
  };
  const saveDisplay = async (display: 'lines' | 'total' | 'none') => {
    if (display === discount.display) return;
    const reply = await notice.run('Zapisuję…', () => saveOfferDiscountDisplay(offerId, display), 'Zapisano sposób pokazania rabatu w PDF');
    if (reply) applyDetail(reply);
  };

  const itemsCard = (
    <View style={styles.card}>
      <View style={styles.headRow}>
        <Text style={[styles.section, styles.flex]}>Pozycje oferty ({detail.items.length})</Text>
        {canEdit ? <SmallButton label="Dodaj pozycję" icon="plus" primary onPress={() => navigation.navigate('OfferItem', { offerId })} /> : null}
      </View>
      {canEdit && detail.items.length > 1 ? <Text style={styles.hint}>Kolejność zmienisz, przeciągając pozycję za uchwyt ≡.</Text> : null}
      {detail.items.length ? (
        <ReorderableList items={detail.items} keyOf={(item) => item.id} onMove={(from, to) => void moveItem(from, to)}
          disabled={!canEdit || detail.items.length < 2} onDragChange={setDragging}
          renderItem={(item, _, handle) => itemRow(item, handle)} />
      ) : <Text style={styles.muted}>Brak pozycji.{canEdit ? ' Dodaj pierwszą pozycję z katalogu.' : ''}</Text>}
      {canEdit ? <Text style={styles.hint}>Wymagania techniczne, pakiety oferty, logistyka i propozycje dodatkowe — „Otwórz w CRM”.</Text> : null}
    </View>
  );

  const summaryCard = (
    <View style={styles.card}>
      <Text style={styles.section}>Podsumowanie</Text>
      <View style={styles.summaryHead}>
        <Text style={[styles.label, styles.flex]}>Cała oferta</Text>
        <Text style={[styles.label, styles.amount]}>Netto</Text>
        <Text style={[styles.label, styles.amount]}>Brutto</Text>
      </View>
      {detail.summary.rows.map((row, index) => (
        <View key={`${row.label}-${index}`} style={styles.summaryRow}>
          <Text style={[row.emphasis ? styles.strong : styles.value, styles.flex, row.net < 0 && styles.green]}>{row.label}</Text>
          <Text style={[row.emphasis ? styles.strong : styles.value, styles.amount, row.net < 0 && styles.green]}>{money(row.net)}</Text>
          <Text style={[row.emphasis ? styles.strong : styles.value, styles.amount, row.net < 0 && styles.green]}>{money(row.gross)}</Text>
        </View>
      ))}
      <Text style={styles.muted}>{detail.summary.vat}</Text>
      {detail.summary.logisticsNote ? <Text style={styles.muted}>{detail.summary.logisticsNote}</Text> : null}
      {detail.summary.discountNote ? <Text style={styles.muted}>{detail.summary.discountNote}</Text> : null}
      {canEdit && !detail.summary.calculation ? (
        <View style={styles.discount}>
          {discountOpen ? (
            <>
              <Text style={styles.value}>Rabat całej oferty — od {money(discount.listNet)} netto</Text>
              <Segmented value={discountMode} onChange={setDiscountMode}
                options={[{ id: 'amount', label: 'Kwota netto' }, { id: 'percent', label: 'Procent' }, { id: 'target', label: 'Cena docelowa' }]} />
              <TextInput value={discountValue} onChangeText={setDiscountValue} keyboardType="decimal-pad" style={kit.input} placeholderTextColor={colors.text.tertiary}
                placeholder={discountMode === 'percent' ? 'np. 10' : discountMode === 'target' ? `np. ${Math.round(discount.listNet * 0.9)}` : 'np. 500'} />
              <View style={styles.rowWrap}>
                <SmallButton label="Zapisz rabat" icon="check" primary disabled={!discountValue.trim()} onPress={() => void saveDiscount(discountMode, discountValue)} />
                {discount.amount > 0 ? <SmallButton label="Usuń rabat" icon="x-circle" onPress={() => void saveDiscount('amount', '0')} /> : null}
                <SmallButton label="Anuluj" icon="x" onPress={() => setDiscountOpen(false)} />
              </View>
            </>
          ) : (
            <View style={styles.rowWrap}>
              <SmallButton label={discount.amount > 0 ? 'Edytuj rabat' : 'Dodaj rabat'} icon="percent"
                onPress={() => { setDiscountMode('amount'); setDiscountValue(discount.amount > 0 ? String(Math.round(discount.amount * 100) / 100).replace('.', ',') : ''); setDiscountOpen(true); }} />
            </View>
          )}
          <Text style={styles.label}>Rabat w PDF</Text>
          <Segmented value={discount.display as 'lines' | 'total' | 'none'} onChange={(display) => void saveDisplay(display)}
            options={[{ id: 'lines', label: 'Przy pozycjach' }, { id: 'total', label: 'Rabat łączny' }, { id: 'none', label: 'Ceny po rabacie' }]} />
        </View>
      ) : null}
      <View style={styles.divider} />
      <Text style={styles.muted}>Utworzona: {offerDayTime(offer.createdAt)}</Text>
      <Text style={styles.muted}>Ostatnia aktualizacja: {offerDayTime(offer.updatedAt)}</Text>
      <Text style={styles.muted}>Wygasa: {offerDay(offer.validUntil)}</Text>
    </View>
  );

  const inquiryCard = detail.inquiry ? (
    <View style={styles.card}>
      <Text style={styles.section}>Kontekst zapytania</Text>
      <Text style={styles.value}>{detail.inquiry.title}</Text>
      {detail.inquiry.message ? <Text style={styles.muted} numberOfLines={8}>{detail.inquiry.message}</Text> : null}
      {[detail.inquiry.client, detail.inquiry.email, detail.inquiry.phone].filter(Boolean).length
        ? <Text style={styles.muted}>{[detail.inquiry.client, detail.inquiry.email, detail.inquiry.phone].filter(Boolean).join(' · ')}</Text> : null}
      <View style={styles.rowWrap}><SmallButton label="Otwórz zapytanie" icon="phone-call" onPress={() => navigateToInquiry(detail.inquiry!.id)} /></View>
    </View>
  ) : null;

  const history = allHistory ? detail.history : detail.history.slice(0, 5);
  const historyCard = detail.history.length ? (
    <View style={styles.card}>
      <Text style={styles.section}>Historia zmian</Text>
      {history.map((row) => (
        <View key={row.id} style={styles.historyRow}>
          <View style={styles.historyDot} />
          <View style={styles.flex}>
            <Text style={styles.value}>{row.description || row.type}</Text>
            <Text style={styles.muted}>{[offerDayTime(row.at), row.author].filter(Boolean).join(' · ')}</Text>
          </View>
        </View>
      ))}
      {detail.history.length > 5 ? (
        <TouchableOpacity onPress={() => setAllHistory((value) => !value)} accessibilityRole="button">
          <Text style={styles.link}>{allHistory ? 'Pokaż mniej' : `Pokaż wszystkie (${detail.history.length})`}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  ) : null;

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={[styles.content, wide && styles.contentWide]} keyboardShouldPersistTaps="handled" scrollEnabled={!dragging}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.primary.gold} />}>
        {header}
        {createdCard}
        {wide ? (
          <View style={styles.columns}>
            <View style={styles.mainColumn}>
              {assumptionsCard}
              {itemsCard}
              {historyCard}
            </View>
            <View style={styles.sideColumn}>
              {documentCard}
              {basicCard}
              {inquiryCard}
              {summaryCard}
            </View>
          </View>
        ) : (
          <>
            {documentCard}
            {basicCard}
            {assumptionsCard}
            {itemsCard}
            {summaryCard}
            {inquiryCard}
            {historyCard}
          </>
        )}
      </ScrollView>
      <NoticeScope value={notice.scope}>
        <Sheet visible={statusOpen} title="Status oferty" subtitle="Akceptację oferty wykonasz przy rezerwacji sprzętu albo w zapytaniu (CRM)." width={480}
          onClose={() => setStatusOpen(false)} footer={<SmallButton label="Anuluj" icon="x" onPress={() => setStatusOpen(false)} />}>
          <SelectList options={MANUAL_OFFER_STATUSES.map((id) => ({ id, label: offerStatus(id).label }))} selected={[offer.status]}
            onToggle={(id) => void changeStatus(id)} />
        </Sheet>
        <OfferAssumptionsEditor offerId={offerId} visible={assumptions !== null} startWithAI={assumptions === 'ai'} notice={notice}
          onClose={() => setAssumptions(null)} onSaved={(next) => { setAssumptions(null); applyDetail(next); }} />
      </NoticeScope>
      {notice.overlay}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background.primary },
  flex: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  centerText: { textAlign: 'center' },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  rowCenter: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  content: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
  contentWide: { paddingHorizontal: spacing.xl },
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  // Lewa kolumna (założenia, pozycje, historia) : prawa (dokument, informacje, podsumowanie) = 6 : 4.
  mainColumn: { flex: 6, gap: spacing.md, minWidth: 0 },
  sideColumn: { flex: 4, gap: spacing.md, minWidth: 0 },
  card: { gap: spacing.sm, padding: spacing.md, borderRadius: 14, backgroundColor: colors.background.tertiary, borderWidth: 1, borderColor: colors.border.default },
  successCard: { borderColor: withAlpha(colors.status.success, 0.5), backgroundColor: withAlpha(colors.status.success, 0.08) },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  heading: { color: colors.text.primary, fontFamily: typography.fontFamilies.heading, textTransform: 'uppercase', fontSize: 18, fontWeight: '400' },
  section: { color: colors.text.primary, fontFamily: typography.fontFamilies.heading, textTransform: 'uppercase', fontSize: 15, fontWeight: '400' },
  badge: { color: colors.primary.gold, fontSize: 11, fontWeight: '600', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: glow(0.08), overflow: 'hidden' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  statusText: { color: colors.text.primary, fontSize: 14 },
  totals: { gap: 2 },
  gross: { color: colors.primary.gold, fontSize: 20, fontWeight: '700' },
  label: { color: colors.text.tertiary, fontSize: 12, textTransform: 'uppercase' },
  value: { color: colors.text.primary, fontSize: 14 },
  strong: { color: colors.text.primary, fontSize: 14, fontWeight: '700' },
  muted: { color: colors.text.tertiary, fontSize: 13 },
  hint: { color: colors.text.tertiary, fontSize: 12 },
  warning: { color: tone('#fbbf24'), fontSize: 13 },
  link: { color: colors.primary.gold, fontSize: 14 },
  green: { color: colors.status.success },
  accentSmall: { color: colors.primary.gold, fontSize: 12 },
  infoRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 4 },
  infoIcon: { marginTop: 2 },
  assumptions: { gap: spacing.sm },
  assumption: { gap: 4, padding: spacing.sm, borderRadius: 12, backgroundColor: shade(0.18), borderWidth: 1, borderColor: glow(0.06) },
  assumptionBadge: { alignSelf: 'flex-start', minWidth: 44, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, backgroundColor: colors.secondary.burgundy },
  assumptionBadgeText: { color: '#ffffff', fontSize: 15, fontWeight: '700', textAlign: 'center' },
  item: { gap: 6, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border.default },
  itemHead: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  thumb: { width: 64, height: 48, borderRadius: 8, backgroundColor: shade(0.25) },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center' },
  itemName: { color: colors.text.primary, fontSize: 15, fontWeight: '600' },
  itemTotals: { alignItems: 'flex-end', gap: 2 },
  itemNet: { color: colors.primary.gold, fontSize: 15, fontWeight: '600' },
  addons: { gap: 4, padding: spacing.sm, borderRadius: 10, backgroundColor: shade(0.15) },
  addon: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  summaryHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 3 },
  amount: { width: 110, textAlign: 'right' },
  divider: { height: 1, backgroundColor: colors.border.default, marginVertical: 4 },
  historyRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  itemActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  discount: { gap: spacing.sm, padding: spacing.sm, borderRadius: 12, backgroundColor: shade(0.15) },
  historyDot: { width: 8, height: 8, borderRadius: 4, marginTop: 6, backgroundColor: withAlpha(colors.primary.gold, 0.6) },
});
