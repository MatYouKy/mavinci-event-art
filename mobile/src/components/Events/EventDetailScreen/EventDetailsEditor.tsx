import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Modal, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';

import {
  DateTimeField, Label, NoticeScope, SelectField, SelectList, Sheet, SheetActions, SmallButton, afterModal, kit, useNotice, type SelectOption,
} from '../../Inquiries/InquiryKit';
import {
  CONFIRMATION_STATUSES, EVENT_STATUSES, WAREHOUSE_STATUSES, confirmationPreview, createLocation, eventLocations, loadDetailsExtras, loadDetailsPage,
  locationLabel, placeDetails, realizationCompanies, saveEventRooms, searchPlaces, sendConfirmation, setEventCategory, setEventCompany, setEventStatus,
  statusLabel, updateEventFields, type ConfirmationPreview, type DetailsExtras, type DetailsPage, type LocationOption, type PlacePrediction,
  type RealizationCompany,
} from '../../../lib/eventDetailsApi';
import { colors, glow, spacing, tone } from '../../../theme';
import { useAuth } from '../../../contexts/AuthContext';
import { hasPermission } from '../../../lib/permissions';
import { EventClientSheet } from './EventClientSheet';

/*
 * Edycja szczegółów i status eventu w telefonie i na tablecie — 1:1 z zakładką Szczegóły w CRM (`EventsDetailsTab`,
 * `EventDetailsAction`) i na Macu (`EventDetailsTab`, `EventDetailsActionCard`), przez to samo API serwera:
 * - „Edycja eventu” (administrator, autor, prowadzący event): firma realizująca, termin (z opcjonalnym końcem), lokalizacja
 *   z listy albo nowa z wyszukiwarki miejsc Google, sale obiektu ze sceną / DJ-em, klient i osoby kontaktowe, opis, notatki;
 * - „Status i akcje” (wgląd w dokumenty handlowe): kategoria (z uprawnieniem do ofert), status eventu (statusy magazynu
 *   „W przygotowaniu” i „Gotowy do realizacji” ustawia magazyn; „Rozliczony” oznacza faktury jako zapłacone — serwer),
 *   potwierdzenie realizacji e-mailem dla klienta (podgląd odbiorcy, historia wysyłki; po zmianie na „Oferta zaakceptowana”
 *   okno wysyłki otwiera się samo), „Nowa oferta” — kreator oferty w aplikacji (moduł Oferty i uprawnienie do tworzenia ofert;
 *   lista ofert eventu — zakładka „Oferty”).
 * Po zapisie odświeża się karta eventu (nagłówek, Szczegóły).
 */

type SheetKind = 'company' | 'dates' | 'location' | 'rooms' | 'client' | 'description' | 'notes' | 'category' | 'status' | 'confirmation';

const dateFormat = new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const formatDate = (value: string | null) => {
  const time = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(time) ? dateFormat.format(new Date(time)) : '—';
};

export function EventDetailsEditor({ eventId, refreshKey, onChanged }: { eventId: string; refreshKey?: number; onChanged?: () => void }) {
  const [state, setState] = useState<{ eventId: string; page: DetailsPage; extras: DetailsExtras | null } | null>(null);
  const [sheet, setSheet] = useState<SheetKind | null>(null);
  const notice = useNotice();
  const version = useRef(0);
  const navigation = useNavigation<any>();
  const { employee } = useAuth();
  // Kreator oferty jak na Macu: moduł Oferty (podgląd) i tworzenie ofert (oferty, prowadzenie albo tworzenie eventów).
  const canOfferWizard = (hasPermission(employee, 'offers_view') || hasPermission(employee, 'offers_manage'))
    && ['offers_manage', 'events_manage', 'events_create'].some((scope) => hasPermission(employee, scope));

  const load = useCallback(async () => {
    const current = ++version.current;
    try {
      const page = await loadDetailsPage(eventId);
      if (current !== version.current) return;
      if (!page) {
        setState(null);
        return;
      }
      const extras = await loadDetailsExtras(eventId, page.flags.canEventManage).catch(() => null);
      if (current === version.current) setState({ eventId, page, extras });
    } catch {
      // Bez serwera CRM — Szczegóły do odczytu (poniżej), bez edycji.
      if (current === version.current) setState(null);
    }
  }, [eventId]);

  useEffect(() => {
    setSheet(null);
    void load();
  }, [load]);
  const lastRefresh = useRef(refreshKey);
  useEffect(() => {
    if (refreshKey === lastRefresh.current) return;
    lastRefresh.current = refreshKey;
    void load();
  }, [refreshKey, load]);

  const saved = useCallback(async (message: string) => {
    notice.notify(message);
    setSheet(null);
    await load();
    onChanged?.();
  }, [load, notice, onChanged]);

  const data = state?.eventId === eventId ? state : null;
  if (!data) return null;
  const { page, extras } = data;
  const { flags, event } = page;
  const canEdit = flags.isAdmin || flags.isCreator || flags.canEventManage;
  const showActions = flags.canViewCommercials && flags.canViewCommercialDocs;
  if (!canEdit && !showActions) return null;

  const category = page.categories.find((item) => item.id === event.categoryId) ?? null;
  const rooms = extras?.rooms ?? null;
  const roomNames = rooms && !rooms.error ? rooms.rooms.filter((room) => rooms.selected.includes(room.id)).map((room) => room.name) : [];
  const stageName = rooms?.stage ? rooms.rooms.find((room) => room.id === rooms.stage)?.name ?? 'Nie znaleziono zapisanej sali' : null;
  const companyName = extras?.company?.legalName || extras?.company?.name || event.companyName;
  const sheetOpen = sheet !== null;

  const row = (icon: React.ComponentProps<typeof Feather>['name'], label: string, value: React.ReactNode, action?: { label: string; onPress: () => void }) => (
    <View style={styles.row}>
      <Feather name={icon} size={16} color={colors.primary.gold} style={styles.rowIcon} />
      <View style={styles.flex}>
        <Text style={styles.label}>{label}</Text>
        {typeof value === 'string' ? <Text style={styles.value}>{value}</Text> : value}
      </View>
      {action ? (
        <TouchableOpacity onPress={action.onPress} style={styles.edit} accessibilityRole="button" accessibilityLabel={`${action.label}: ${label}`}>
          <Feather name="edit-2" size={13} color={colors.primary.gold} />
          <Text style={styles.editText}>{action.label}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );

  return (
    <View style={styles.container}>
      {notice.scope.toast && !sheetOpen ? (
        <View style={[styles.banner, notice.scope.toast.error ? styles.bannerError : styles.bannerOk]} accessibilityLiveRegion="polite">
          <Feather name={notice.scope.toast.error ? 'alert-circle' : 'check-circle'} size={15} color={notice.scope.toast.error ? colors.status.error : colors.status.success} />
          <Text style={styles.bannerText}>{notice.scope.toast.text}</Text>
        </View>
      ) : null}

      {canEdit ? (
        <View style={styles.card}>
          <Text style={styles.heading}>Edycja eventu</Text>
          {row('briefcase', 'Firma realizująca', companyName || 'Brak przypisanej firmy', { label: 'Zmień', onPress: () => setSheet('company') })}
          {row('calendar', 'Termin', `${formatDate(event.start)}${event.end ? `\ndo ${formatDate(event.end)}` : ''}`, { label: 'Zmień', onPress: () => setSheet('dates') })}
          {row('map-pin', 'Lokalizacja', (
            <>
              <Text style={styles.value}>{page.location ? [page.location.name, page.location.city].filter(Boolean).join(', ') : 'Brak lokalizacji'}</Text>
              {rooms ? (
                rooms.error ? <Text style={styles.error}>Nie udało się pobrać sal eventu.</Text>
                  : roomNames.length ? <Text style={styles.muted}>Sale: {roomNames.join(', ')}{stageName ? ` · scena / DJ: ${stageName}` : ''}</Text>
                    : rooms.rooms.length ? <Text style={styles.muted}>Sala: nie wskazano</Text> : null
              ) : null}
              {rooms && !rooms.error ? <TouchableOpacity onPress={() => setSheet('rooms')} accessibilityRole="button"><Text style={styles.link}>Sale eventu</Text></TouchableOpacity> : null}
            </>
          ), { label: 'Zmień', onPress: () => setSheet('location') })}
          {flags.canViewClient ? row(event.clientType === 'business' ? 'users' : 'user', 'Klient',
            event.clientType === 'business'
              ? [event.organizationName || 'Brak klienta', page.contactName ? `osoba kontaktowa: ${page.contactName}` : null].filter(Boolean).join(' · ')
              : page.contactName || 'Brak klienta',
            flags.canEventManage ? { label: 'Zmień', onPress: () => setSheet('client') } : undefined) : null}
          {row('align-left', 'Opis eventu', (
            <Text style={[styles.value, !event.description && styles.muted]} numberOfLines={3}>{event.description || 'Brak opisu'}</Text>
          ), { label: 'Edytuj', onPress: () => setSheet('description') })}
          {row('file-text', 'Notatki', (
            <Text style={[styles.value, !event.notes && styles.muted]} numberOfLines={3}>{event.notes || 'Brak notatek'}</Text>
          ), { label: 'Edytuj', onPress: () => setSheet('notes') })}
        </View>
      ) : null}

      {showActions ? (
        <View style={styles.card}>
          <Text style={styles.heading}>Status i akcje</Text>
          {row('tag', 'Kategoria', category?.name || 'Brak kategorii', flags.canOffers ? { label: 'Zmień', onPress: () => setSheet('category') } : undefined)}
          {flags.canEventManage ? row('activity', 'Status eventu', statusLabel(event.status), { label: 'Zmień', onPress: () => setSheet('status') }) : null}
          {flags.canEventManage && CONFIRMATION_STATUSES.includes(event.status) ? (
            <View style={styles.confirmation}>
              {extras?.confirmation?.historyError ? (
                <Text style={styles.warning}>Nie udało się sprawdzić historii wysyłki potwierdzenia.</Text>
              ) : extras?.confirmation?.delivery ? (
                <Text style={styles.sent}>
                  Potwierdzenie wysłane e-mailem · {formatDate(extras.confirmation.delivery.sentAt)} · {extras.confirmation.delivery.recipient}
                </Text>
              ) : null}
              <SmallButton icon="mail" label={extras?.confirmation?.delivery ? 'Wyślij potwierdzenie ponownie' : 'Wyślij potwierdzenie do klienta'}
                onPress={() => setSheet('confirmation')} />
            </View>
          ) : null}
          {canOfferWizard ? (
            <View style={styles.offerAction}>
              <SmallButton icon="file-plus" label="Nowa oferta" primary onPress={() => navigation.navigate('OfferWizard', { eventId, eventName: event.name || undefined })} />
              <Text style={[styles.muted, styles.flex]}>Kreator: klient, produkty z katalogu i cena, potem PDF i wysyłka. Lista ofert — zakładka „Oferty”.</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      <NoticeScope value={notice.scope}>
        <CompanySheet eventId={eventId} visible={sheet === 'company'} current={event.companyId} notice={notice} onClose={() => setSheet(null)}
          onSaved={() => void saved('Zmieniono firmę realizującą')} />
        <DatesSheet eventId={eventId} visible={sheet === 'dates'} start={event.start} end={event.end} notice={notice} onClose={() => setSheet(null)}
          onSaved={() => void saved('Termin zapisany')} />
        <LocationSheet eventId={eventId} visible={sheet === 'location'} currentId={event.locationId} notice={notice} onClose={() => setSheet(null)}
          onSaved={() => void saved('Lokalizacja zapisana')} />
        <RoomsSheet eventId={eventId} visible={sheet === 'rooms'} rooms={rooms} notice={notice} onClose={() => setSheet(null)}
          onSaved={() => void saved('Sale zapisane. Jeśli wytyczne były już wysłane, wyślij je ponownie z nowym miejscem realizacji.')} />
        <EventClientSheet eventId={eventId} visible={sheet === 'client'} notice={notice} onClose={() => setSheet(null)}
          onSaved={() => void saved('Klient zapisany')} />
        <TextSheet eventId={eventId} visible={sheet === 'description' || sheet === 'notes'} field={sheet === 'notes' ? 'notes' : 'description'}
          value={sheet === 'notes' ? event.notes : event.description} notice={notice} onClose={() => setSheet(null)}
          onSaved={() => void saved(sheet === 'notes' ? 'Notatki zapisane' : 'Opis zapisany')} />
        <CategorySheet eventId={eventId} visible={sheet === 'category'} categories={page.categories} current={event.categoryId} notice={notice}
          onClose={() => setSheet(null)} onSaved={() => void saved('Zaktualizowano kategorię eventu')} />
        <StatusSheet eventId={eventId} visible={sheet === 'status'} current={event.status} notice={notice} onClose={() => setSheet(null)}
          onSaved={async (status) => {
            notice.notify(`Status eventu: ${statusLabel(status)}`);
            setSheet(null);
            await load();
            onChanged?.();
            // Po akceptacji oferty — okno potwierdzenia dla klienta (jak w CRM i na Macu).
            if (status === 'offer_accepted' && event.status !== 'offer_accepted') afterModal(() => setSheet('confirmation'));
          }} />
        <ConfirmationSheet eventId={eventId} visible={sheet === 'confirmation'} alreadySent={Boolean(extras?.confirmation?.delivery)} notice={notice}
          onClose={() => setSheet(null)} onSent={(message) => void saved(message)} />
      </NoticeScope>
      <Modal visible={Boolean(notice.busy) && !sheetOpen} transparent animationType="fade" onRequestClose={() => undefined}>
        <View style={styles.busy}>
          <View style={styles.busyCard}>
            <ActivityIndicator color={colors.primary.gold} />
            <Text style={styles.bannerText}>{notice.busy}</Text>
          </View>
        </View>
      </Modal>
    </View>
  );
}

type Notice = ReturnType<typeof useNotice>;
type SheetProps = { eventId: string; visible: boolean; notice: Notice; onClose: () => void; onSaved: () => void };

const closeButton = (onClose: () => void, label = 'Anuluj') => (
  <TouchableOpacity onPress={onClose} style={kit.secondary}><Text style={kit.secondaryText}>{label}</Text></TouchableOpacity>
);

// ── Firma realizująca ──────────────────────────────────────────────────────────────────────────────────────────────

function CompanySheet({ eventId, visible, current, notice, onClose, onSaved }: SheetProps & { current: string | null }) {
  const [companies, setCompanies] = useState<RealizationCompany[] | null>(null);
  const [selected, setSelected] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!visible) return;
    let active = true;
    setSelected(current || '');
    setCompanies(null);
    realizationCompanies(eventId)
      .then((rows) => { if (active) setCompanies(rows); })
      .catch((cause) => { if (active) { setCompanies([]); notice.notify(cause?.message || 'Nie udało się pobrać firm.', true); } });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, eventId, current]);
  const save = async () => {
    if (!selected) return notice.notify('Wybierz firmę realizującą.', true);
    setSaving(true);
    const done = await notice.run('Zapisywanie…', () => setEventCompany(eventId, selected));
    setSaving(false);
    if (done) onSaved();
  };
  return (
    <Sheet visible={visible} title="Firma realizująca" width={520} onClose={() => { if (!saving) onClose(); }}
      footer={<SheetActions onCancel={onClose} onConfirm={() => void save()} label="Zapisz" saving={saving} disabled={!selected || selected === current} />}>
      {!companies ? <ActivityIndicator color={colors.primary.gold} /> : companies.length === 0 ? <Text style={styles.muted}>Brak aktywnych firm.</Text> : companies.map((company) => (
        <TouchableOpacity key={company.id} onPress={() => setSelected(company.id)} style={[styles.option, selected === company.id && styles.optionActive]}
          accessibilityRole="radio" accessibilityState={{ checked: selected === company.id }}>
          {company.logoUrl ? <Image source={{ uri: company.logoUrl }} style={styles.logo} resizeMode="contain" /> : (
            <View style={[styles.logo, styles.logoEmpty]}><Feather name="briefcase" size={16} color={colors.primary.gold} /></View>
          )}
          <View style={styles.flex}>
            <Text style={styles.value}>{company.legalName || company.name}</Text>
            {company.nip || company.email ? <Text style={styles.muted}>{company.nip ? `NIP: ${company.nip}` : company.email}</Text> : null}
          </View>
          {selected === company.id ? <Feather name="check" size={18} color={colors.primary.gold} /> : null}
        </TouchableOpacity>
      ))}
    </Sheet>
  );
}

// ── Termin ─────────────────────────────────────────────────────────────────────────────────────────────────────────

function DatesSheet({ eventId, visible, start, end, notice, onClose, onSaved }: SheetProps & { start: string | null; end: string | null }) {
  const [from, setFrom] = useState(new Date());
  const [to, setTo] = useState(new Date());
  const [hasEnd, setHasEnd] = useState(true);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!visible) return;
    const startDate = start && Number.isFinite(Date.parse(start)) ? new Date(start) : new Date();
    setFrom(startDate);
    setTo(end && Number.isFinite(Date.parse(end)) ? new Date(end) : new Date(startDate.getTime() + 4 * 3_600_000));
    setHasEnd(Boolean(end));
  }, [visible, start, end]);
  const invalid = hasEnd && to.getTime() <= from.getTime();
  const save = async () => {
    if (invalid) return notice.notify('Zakończenie musi być późniejsze niż rozpoczęcie eventu.', true);
    setSaving(true);
    const done = await notice.run('Zapisywanie terminu…', () => updateEventFields(eventId, {
      event_date: from.toISOString(), event_end_date: hasEnd ? to.toISOString() : null,
    }));
    setSaving(false);
    if (done) onSaved();
  };
  return (
    <Sheet visible={visible} title="Termin eventu" subtitle="Czas polski" width={520} onClose={() => { if (!saving) onClose(); }}
      footer={<SheetActions onCancel={onClose} onConfirm={() => void save()} label="Zapisz termin" saving={saving} disabled={invalid} />}>
      <Label>Data rozpoczęcia</Label>
      <DateTimeField value={from} onChange={setFrom} />
      <View style={styles.switchRow}>
        <Switch value={hasEnd} onValueChange={setHasEnd} trackColor={{ true: colors.primary.gold, false: glow(0.2) }} />
        <Text style={[styles.value, styles.flex]}>Data zakończenia (opcjonalnie)</Text>
      </View>
      {hasEnd ? (
        <>
          <Label>Data zakończenia</Label>
          <DateTimeField value={to} onChange={setTo} minimum={from} />
        </>
      ) : null}
      {invalid ? <Text style={styles.error}>Zakończenie musi być późniejsze niż rozpoczęcie eventu.</Text> : null}
      <Text style={styles.muted}>Zmiana terminu nie przesuwa faz harmonogramu — sprawdź je w zakładce Timeline.</Text>
    </Sheet>
  );
}

// ── Lokalizacja ────────────────────────────────────────────────────────────────────────────────────────────────────

function LocationSheet({ eventId, visible, currentId, notice, onClose, onSaved }: SheetProps & { currentId: string | null }) {
  const [locations, setLocations] = useState<LocationOption[] | null>(null);
  const [selected, setSelected] = useState<string>('');
  const [mode, setMode] = useState<'list' | 'new'>('list');
  const [query, setQuery] = useState('');
  const [predictions, setPredictions] = useState<PlacePrediction[]>([]);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const session = useRef('');
  const searchVersion = useRef(0);

  const reload = useCallback(async () => {
    try {
      setLocations(await eventLocations(eventId));
    } catch (cause: any) {
      setLocations([]);
      notice.notify(cause?.message || 'Nie udało się pobrać lokalizacji.', true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);
  useEffect(() => {
    if (!visible) return;
    setSelected(currentId || '');
    setMode('list');
    setQuery('');
    setPredictions([]);
    setLocations(null);
    session.current = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    void reload();
  }, [visible, currentId, reload]);

  // Wyszukiwarka miejsc Google (Polska, po polsku) — z opóźnieniem, ostatnie zapytanie wygrywa.
  useEffect(() => {
    if (!visible || mode !== 'new') return;
    const input = query.trim();
    const current = ++searchVersion.current;
    if (input.length < 3) {
      setPredictions([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = setTimeout(() => {
      searchPlaces(eventId, input, session.current)
        .then((rows) => { if (current === searchVersion.current) setPredictions(rows); })
        .catch((cause) => { if (current === searchVersion.current) notice.notify(cause?.message || 'Nie udało się wyszukać miejsca.', true); })
        .finally(() => { if (current === searchVersion.current) setSearching(false); });
    }, 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, mode, visible, eventId]);

  const options: SelectOption[] = (locations || []).map((location) => ({
    id: location.id, label: location.name,
    detail: [location.address, [location.city, location.postalCode].filter(Boolean).join(' ')].filter((part) => part && part.trim()).join(', ') || location.formattedAddress || undefined,
  }));

  const addPlace = async (prediction: PlacePrediction) => {
    const created = await notice.run('Dodawanie lokalizacji…', async () => {
      const details = await placeDetails(eventId, prediction.placeId, session.current);
      return createLocation(eventId, { ...details, name: details.name || prediction.main });
    });
    if (!created) return;
    notice.notify('Lokalizacja została dodana');
    session.current = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    await reload();
    setSelected(created.id);
    setMode('list');
    setQuery('');
  };

  const save = async () => {
    const location = (locations || []).find((item) => item.id === selected);
    if (!location) return notice.notify('Wybierz lokalizację z listy.', true);
    const changes: Record<string, unknown> = { location_id: location.id, location: locationLabel(location) };
    // Inny obiekt — sale poprzedniego przestają obowiązywać (jak w CRM).
    if (location.id !== currentId) {
      changes.location_room_ids = [];
      changes.stage_room_id = null;
    }
    setSaving(true);
    const done = await notice.run('Zapisywanie lokalizacji…', () => updateEventFields(eventId, changes));
    setSaving(false);
    if (done) onSaved();
  };

  return (
    <Sheet visible={visible} title="Lokalizacja eventu" width={620} onClose={() => { if (!saving) onClose(); }}
      footer={mode === 'list'
        ? <SheetActions onCancel={onClose} onConfirm={() => void save()} label="Zapisz lokalizację" saving={saving} disabled={!selected} />
        : closeButton(() => setMode('list'), 'Wróć do listy')}>
      {mode === 'list' ? (
        <>
          <View style={styles.between}>
            <Text style={styles.muted}>Twoje lokalizacje ({locations?.length ?? 0})</Text>
            <SmallButton icon="plus" label="Dodaj nową" onPress={() => setMode('new')} />
          </View>
          {!locations ? <ActivityIndicator color={colors.primary.gold} /> : (
            <SelectList options={options} selected={selected ? [selected] : []} onToggle={setSelected} searchable maxHeight={380} emptyText="Brak zapisanych lokalizacji" />
          )}
        </>
      ) : (
        <>
          <Label>Wyszukaj miejsce (Mapy Google)</Label>
          <TextInput value={query} onChangeText={setQuery} style={kit.input} placeholder="Nazwa obiektu albo adres…" placeholderTextColor={colors.text.tertiary}
            autoFocus autoCorrect={false} />
          {searching ? <ActivityIndicator color={colors.primary.gold} /> : null}
          {!searching && query.trim().length >= 3 && !predictions.length ? <Text style={styles.muted}>Brak wyników.</Text> : null}
          {predictions.map((prediction) => (
            <TouchableOpacity key={prediction.placeId} style={styles.option} onPress={() => void addPlace(prediction)} accessibilityRole="button">
              <Feather name="map-pin" size={16} color={colors.primary.gold} />
              <View style={styles.flex}>
                <Text style={styles.value}>{prediction.main}</Text>
                {prediction.secondary ? <Text style={styles.muted}>{prediction.secondary}</Text> : null}
              </View>
              <Feather name="plus" size={16} color={colors.primary.gold} />
            </TouchableOpacity>
          ))}
          <Text style={styles.muted}>Wybrane miejsce zapisuje się jako nowa lokalizacja (adres, współrzędne, link do mapy) i od razu jest zaznaczone na liście.</Text>
        </>
      )}
    </Sheet>
  );
}

// ── Sale ───────────────────────────────────────────────────────────────────────────────────────────────────────────

function RoomsSheet({ eventId, visible, rooms, notice, onClose, onSaved }: SheetProps & { rooms: DetailsExtras['rooms'] }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [stage, setStage] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!visible || !rooms) return;
    setSelected(rooms.selected);
    setStage(rooms.stage || '');
  }, [visible, rooms]);
  if (!rooms) return null;
  const save = async () => {
    setSaving(true);
    const done = await notice.run('Zapisywanie sal…', () => saveEventRooms(eventId, {
      locationId: rooms.locationId, ids: selected, stage: stage || null, originalIds: rooms.selected, originalStage: rooms.stage,
    }));
    setSaving(false);
    if (done) onSaved();
  };
  const options: SelectOption[] = rooms.rooms.map((room) => ({ id: room.id, label: room.name, detail: room.notes || undefined }));
  const stageOptions: SelectOption[] = [{ id: '', label: 'Do ustalenia' }, ...rooms.rooms.filter((room) => selected.includes(room.id)).map((room) => ({ id: room.id, label: room.name }))];
  return (
    <Sheet visible={visible} title="Sale eventu" subtitle="Zaznacz wszystkie używane sale, także połączone. Wskaż jedną salę ze sceną lub stanowiskiem DJ-a." width={560}
      onClose={() => { if (!saving) onClose(); }}
      footer={<SheetActions onCancel={onClose} onConfirm={() => void save()} label="Zapisz sale eventu" saving={saving} />}>
      {rooms.rooms.length === 0 ? <Text style={styles.muted}>Ten obiekt nie ma jeszcze zapisanych sal — dodaj je w CRM (Lokalizacje).</Text> : (
        <SelectList options={options} multiple searchable={false} maxHeight={320} selected={selected}
          onToggle={(id) => {
            if (selected.includes(id)) {
              setSelected(selected.filter((item) => item !== id));
              if (stage === id) setStage('');
            } else {
              setSelected([...selected, id]);
            }
          }} />
      )}
      {selected.length ? (
        <>
          <Label>Scena / DJ</Label>
          <SelectField value={stage} options={stageOptions} onChange={setStage} />
        </>
      ) : null}
    </Sheet>
  );
}

// ── Opis i notatki ─────────────────────────────────────────────────────────────────────────────────────────────────

function TextSheet({ eventId, visible, field, value, notice, onClose, onSaved }: SheetProps & { field: 'description' | 'notes'; value: string }) {
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (visible) setDraft(value);
  }, [visible, value]);
  const save = async () => {
    setSaving(true);
    const done = await notice.run('Zapisywanie…', () => updateEventFields(eventId, { [field]: draft }));
    setSaving(false);
    if (done) onSaved();
  };
  return (
    <Sheet visible={visible} title={field === 'notes' ? 'Notatki' : 'Opis eventu'} width={640} onClose={() => { if (!saving) onClose(); }}
      footer={<SheetActions onCancel={onClose} onConfirm={() => void save()} label="Zapisz" saving={saving} disabled={draft === value} />}>
      <TextInput value={draft} onChangeText={setDraft} multiline style={[kit.input, kit.multiline, styles.textArea]}
        placeholder={field === 'notes' ? 'Notatki do eventu' : 'Opis eventu'} placeholderTextColor={colors.text.tertiary} textAlignVertical="top" />
    </Sheet>
  );
}

// ── Kategoria ──────────────────────────────────────────────────────────────────────────────────────────────────────

function CategorySheet({ eventId, visible, categories, current, notice, onClose, onSaved }: SheetProps & {
  categories: DetailsPage['categories']; current: string | null;
}) {
  const [saving, setSaving] = useState(false);
  const options: SelectOption[] = [{ id: '', label: 'Brak kategorii' }, ...categories.map((item) => ({ id: item.id, label: item.name }))];
  const choose = async (id: string) => {
    if ((id || null) === current || saving) return;
    setSaving(true);
    const done = await notice.run('Zapisywanie kategorii…', () => setEventCategory(eventId, id || null));
    setSaving(false);
    if (done) onSaved();
  };
  return (
    <Sheet visible={visible} title="Kategoria eventu" subtitle="Wybierz kategorię z listy — zapis od razu" width={520} onClose={() => { if (!saving) onClose(); }}
      footer={closeButton(onClose)}>
      <SelectList options={options} selected={[current || '']} onToggle={(id) => void choose(id)} searchable={options.length > 8} maxHeight={420} />
    </Sheet>
  );
}

// ── Status ─────────────────────────────────────────────────────────────────────────────────────────────────────────

function StatusSheet({ eventId, visible, current, notice, onClose, onSaved }: Omit<SheetProps, 'onSaved'> & { current: string; onSaved: (status: string) => void }) {
  const [draft, setDraft] = useState(current);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (visible) setDraft(current);
  }, [visible, current]);
  const options: SelectOption[] = EVENT_STATUSES.filter((item) => !WAREHOUSE_STATUSES.includes(item.id)).map((item) => ({ id: item.id, label: item.label }));
  const save = async () => {
    if (draft !== current && WAREHOUSE_STATUSES.includes(draft)) return notice.notify('Ten status ustawia magazyn podczas przygotowania realizacji.', true);
    setSaving(true);
    const done = await notice.run('Zmiana statusu…', () => setEventStatus(eventId, draft, current));
    setSaving(false);
    if (done) onSaved(draft);
  };
  return (
    <Sheet visible={visible} title="Status eventu" subtitle={`Aktualnie: ${statusLabel(current)}`} width={520} onClose={() => { if (!saving) onClose(); }}
      footer={<SheetActions onCancel={onClose} onConfirm={() => void save()} label="Zapisz" saving={saving} disabled={draft === current} />}>
      {WAREHOUSE_STATUSES.includes(current) ? (
        <Text style={styles.muted}>„{statusLabel(current)}” to status magazynu — ustawia go magazyn podczas przygotowania realizacji.</Text>
      ) : null}
      <SelectList options={options} selected={[draft]} onToggle={setDraft} searchable={false} maxHeight={460} />
      {draft === 'settled' && current !== 'settled' ? <Text style={styles.warning}>„Rozliczony” oznaczy faktury eventu jako zapłacone.</Text> : null}
    </Sheet>
  );
}

// ── Potwierdzenie e-mail ───────────────────────────────────────────────────────────────────────────────────────────

function ConfirmationSheet({ eventId, visible, alreadySent, notice, onClose, onSent }: Omit<SheetProps, 'onSaved'> & {
  alreadySent: boolean; onSent: (message: string) => void;
}) {
  const [preview, setPreview] = useState<ConfirmationPreview | null>(null);
  const [loadError, setLoadError] = useState('');
  const [sending, setSending] = useState(false);
  useEffect(() => {
    if (!visible) return;
    let active = true;
    setPreview(null);
    setLoadError('');
    confirmationPreview(eventId)
      .then((reply) => { if (active) setPreview(reply); })
      .catch((cause) => { if (active) setLoadError(cause?.message || 'Nie udało się odczytać odbiorcy.'); });
    return () => { active = false; };
  }, [visible, eventId]);
  const email = preview?.recipientEmail || '';
  const send = async () => {
    if (!email) return notice.notify('Brak potwierdzonego odbiorcy wiadomości dla tego eventu.', true);
    setSending(true);
    const reply = await notice.run('Wysyłanie…', () => sendConfirmation(eventId, email));
    setSending(false);
    if (!reply) return;
    onSent(reply.historyRecorded === false
      ? 'Wiadomość wysłana, ale nie zapisano historii potwierdzenia. Nie wysyłaj ponownie bez sprawdzenia wiadomości wysłanych.'
      : `Wysłano potwierdzenie do ${reply.recipientEmail || email}`);
  };
  return (
    <Sheet visible={visible} title="Potwierdzenie email"
      subtitle={alreadySent ? 'Potwierdzenie zostało już wysłane. Czy wysłać je ponownie do klienta?' : 'Czy wysłać e-mail z potwierdzeniem realizacji do klienta?'}
      width={520} onClose={() => { if (!sending) onClose(); }}
      footer={<SheetActions onCancel={onClose} cancelLabel="Pomiń" onConfirm={() => void send()} label="Wyślij" saving={sending} disabled={!email} />}>
      {loadError ? <Text style={styles.warning}>{loadError} Możesz zapisać akceptację bez wysyłki.</Text>
        : !preview ? <Text style={styles.muted}>Wczytywanie odbiorcy potwierdzenia…</Text> : (
          <View style={styles.previewBox}>
            <Text style={styles.value}>{preview.eventName}</Text>
            <Text style={styles.muted}>{preview.eventDate ? formatDate(preview.eventDate) : 'Termin nie został zapisany'}</Text>
            {email
              ? <Text style={styles.value}>Odbiorca: {email}{preview.recipientName ? ` · ${preview.recipientName}` : ''}</Text>
              : <Text style={styles.warning}>Brak e-maila kontaktu i organizacji eventu. Akceptacja jest możliwa bez wiadomości.</Text>}
            <Text style={styles.muted}>Potwierdzenie realizacji korzysta z danych eventu: terminu, miejsca, harmonogramu i zaakceptowanej oferty. To ten sam szablon co przy zmianie statusu eventu. Nie wystawia ani nie wysyła faktury.</Text>
          </View>
        )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { paddingHorizontal: spacing.md, paddingTop: spacing.md, gap: 12 },
  card: { gap: 10, padding: 14, borderRadius: 12, backgroundColor: colors.background.secondary, borderWidth: 1, borderColor: colors.border.default },
  heading: { fontFamily: 'MBFAtom', textTransform: 'uppercase', fontSize: 15, fontWeight: '400', color: colors.text.primary },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  rowIcon: { marginTop: 2, width: 18 },
  label: { color: colors.text.tertiary, fontSize: 11 },
  value: { color: colors.text.primary, fontSize: 14 },
  muted: { color: colors.text.tertiary, fontSize: 12 },
  error: { color: colors.status.error, fontSize: 12 },
  warning: { color: tone('#fde68a'), fontSize: 12 },
  sent: { color: tone('#6ee7b7'), fontSize: 12 },
  link: { color: colors.primary.gold, fontSize: 13, paddingVertical: 4 },
  edit: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 8, backgroundColor: colors.primary.gold + '14' },
  editText: { color: colors.primary.gold, fontSize: 12 },
  confirmation: { gap: 6 },
  offerAction: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginTop: 4 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10 },
  bannerError: { backgroundColor: 'rgba(239,68,68,0.12)' },
  bannerOk: { backgroundColor: 'rgba(34,197,94,0.12)' },
  bannerText: { flex: 1, color: colors.text.primary, fontSize: 13 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 10, backgroundColor: glow(0.04) },
  optionActive: { backgroundColor: colors.primary.gold + '1f' },
  logo: { width: 40, height: 40, borderRadius: 8, backgroundColor: '#fff' },
  logoEmpty: { alignItems: 'center', justifyContent: 'center', backgroundColor: glow(0.06) },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  textArea: { minHeight: 200 },
  previewBox: { gap: 6, padding: 12, borderRadius: 10, backgroundColor: glow(0.05) },
  busy: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)' },
  busyCard: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 16, borderRadius: 14, backgroundColor: colors.background.elevated },
});
