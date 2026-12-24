import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';

import {
  DateTimeField, Label, NoticeScope, SelectField, SelectList, Sheet, SmallButton, kit, useNotice, type SelectOption,
} from '../components/Inquiries/InquiryKit';
import { OfferWizardFlow, type OfferWizardCreated } from '../components/Offers/OfferWizardFlow';
import { OfferResultPanel } from '../components/Offers/OfferResultPanel';
import { useAuth } from '../contexts/AuthContext';
import { openPdf } from '../lib/driveApi';
import {
  EventFormFailure, addPlace, budgetFromOffer, createContact, createSetup, locationRooms, saveEvent, searchPlaces, specialDays,
  type CreateSetup, type LocationRooms, type SpecialDays,
} from '../lib/eventCreateApi';
import { EVENT_STATUSES, locationLabel, type LocationOption, type PlacePrediction } from '../lib/eventDetailsApi';
import { warsawDate, warsawDay } from '../lib/inquiryWorkspace';
import { organizationFullNameHint, organizationLabel, organizationMatches } from '../lib/organizationName';
import { hasPermission } from '../lib/permissions';
import { navigateToEvent } from '../navigation/navigationRef';
import { colors, glow, shade, spacing, tone, typography, withAlpha } from '../theme';

/*
 * „Nowy event” w telefonie i na tablecie — 1:1 z kreatorem w CRM (`EventWizard`) i na Macu (`EventCreateSheet`), trzy kroki:
 * 1. Szczegóły: firma realizująca (kategoria z marką ją ustawia, marka obowiązkowa blokuje wybór), nazwa, typ klienta,
 *    organizacja i osoba kontaktowa (jedyna wybiera się sama, „Dodaj nową”), osoba prywatna, kategoria, termin z informacją
 *    o nietypowych dniach, lokalizacja z listy albo nowa z Map Google, sale obiektu ze sceną / DJ-em, budżet, status, opis.
 *    Walidację (`eventWizardSchema`) robi serwer — błędy pól pod polami i w zestawieniu, szczegóły dla administratora.
 *    Autor zostaje koordynatorem eventu, jak w CRM.
 * 2. Oferta: kreator oferty dla nowego eventu (`OfferWizardFlow`), po utworzeniu PDF i wysyłka; budżet eventu z oferty.
 * 3. Sprzęt: sprzęt z produktów oferty dodaje baza, pozostały — zakładka „Sprzęt” karty eventu.
 * Serwer: `/bridge/native/v1/events` (`lib/eventCreateApi.ts`).
 */

export type EventCreateRouteParams = {
  /** Dzień z kalendarza (`YYYY-MM-DD`) — termin od razu na ten dzień, 18:00. */
  date?: string;
  clientType?: 'business' | 'individual';
  organizationId?: string;
  contactId?: string;
} | undefined;

type Form = {
  companyId: string;
  name: string;
  clientType: '' | 'business' | 'individual';
  organizationId: string;
  contactId: string;
  categoryId: string;
  start: Date | null;
  end: Date | null;
  location: LocationOption | null;
  roomIds: string[];
  stageRoomId: string | null;
  budget: string;
  status: string;
  description: string;
};

const STEPS = ['Szczegóły', 'Oferta', 'Sprzęt'];
const HOUR = 3_600_000;
const newSession = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
/** Domyślny początek nowego terminu: jutro 18:00 (czas polski). */
const suggestedStart = () => warsawDate(warsawDay(new Date(Date.now() + 24 * HOUR)), '18:00');

export default function EventCreateScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<RouteProp<{ EventCreate: EventCreateRouteParams }, 'EventCreate'>>();
  const initial = route.params;
  const { employee } = useAuth();
  const { width } = useWindowDimensions();
  const wide = width >= 760;
  const notice = useNotice();
  const [setup, setSetup] = useState<CreateSetup | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState(1);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(() => {
    const start = initial?.date && /^\d{4}-\d{2}-\d{2}$/.test(initial.date) ? warsawDate(initial.date, '18:00') : null;
    return {
      companyId: '', name: '', clientType: initial?.clientType ?? '', organizationId: '', contactId: '', categoryId: '', start, end: null,
      location: null, roomIds: [], stageRoomId: null, budget: '', status: 'inquiry', description: '',
    };
  });
  const [orgQuery, setOrgQuery] = useState('');
  const [rooms, setRooms] = useState<LocationRooms | null>(null);
  const [days, setDays] = useState<SpecialDays | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveDetails, setSaveDetails] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [newContact, setNewContact] = useState(false);
  const [contactPending, setContactPending] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);
  /** Kreator oferty w kroku „Oferta” — otwarty i numer otwarcia (każde otwarcie to nowy szkic). */
  const [offerWizard, setOfferWizard] = useState({ open: false, round: 0 });
  const [offer, setOffer] = useState<OfferWizardCreated | null>(null);
  const scroll = useRef<ScrollView>(null);
  const initialClient = useRef(false);
  /** Wybrana lokalizacja — sale wczytane dla poprzedniej nie nadpisują bieżącej. */
  const locationRef = useRef<string | null>(null);
  /** Lokalizacja wpisana sama z hotelu-klienta — ręcznie wybrana zostaje przy zmianie klienta, wpisana sama znika. */
  const autoLocation = useRef<string | null>(null);

  // Kreator oferty jak na Macu: moduł Oferty (podgląd) i tworzenie ofert.
  const canOfferWizard = (hasPermission(employee, 'offers_view') || hasPermission(employee, 'offers_manage'))
    && ['offers_manage', 'events_manage', 'events_create'].some((scope) => hasPermission(employee, scope));
  const update = (change: Partial<Form>) => setForm((current) => ({ ...current, ...change }));

  /** Sale wybranej lokalizacji (odpowiedź dla poprzedniej lokalizacji nie nadpisuje bieżącej). */
  const loadRooms = (id: string | null) => {
    setRooms(null);
    locationRef.current = id;
    if (!id) return;
    locationRooms(id)
      .then((value) => { if (locationRef.current === id) setRooms(value); })
      .catch(() => { if (locationRef.current === id) setRooms({ error: true, rooms: [] }); });
  };

  /**
   * Hotel jako klient: jego lokalizacja od razu w polu „Lokalizacja” (tam odbywa się prawie każde wydarzenie) — jak w CRM
   * i na Macu. Lokalizacja wybrana ręcznie zostaje; wpisana sama znika przy zmianie klienta na innego niż hotel.
   */
  const applyVenue = (list: CreateSetup | null, organizationId: string, current: LocationOption | null) => {
    if (current && current.id !== autoLocation.current) return;
    const venueId = list?.organizations.find((entry) => entry.id === organizationId)?.venueLocationId ?? null;
    const venue = venueId ? list?.locations.find((entry) => entry.id === venueId) ?? null : null;
    if (venue) {
      autoLocation.current = venue.id;
      if (current?.id === venue.id) return;
      update({ location: venue, roomIds: [], stageRoomId: null });
      loadRooms(venue.id);
    } else if (current) {
      autoLocation.current = null;
      update({ location: null, roomIds: [], stageRoomId: null });
      loadRooms(null);
    }
  };

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const next = await createSetup();
      if (!next.canCreate) throw new Error('Nie masz uprawnień do tworzenia eventów.');
      setSetup(next);
      // Firma realizująca bez opcji „wszystkie”: domyślna działalność albo pierwsza z listy.
      setForm((current) => (current.companyId ? current
        : { ...current, companyId: next.companies.find((company) => company.isDefault)?.id ?? next.companies[0]?.id ?? '' }));
      // Klient z karty kontaktu — raz, po wczytaniu list.
      if (!initialClient.current) {
        initialClient.current = true;
        const organization = initial?.organizationId;
        const contact = initial?.contactId || '';
        if (organization && next.organizations.some((row) => row.id === organization)) {
          const own = next.contacts.filter((row) => row.organizationIds.includes(organization));
          const chosen = contact && own.some((row) => row.id === contact) ? contact : own.length === 1 ? own[0].id : '';
          setForm((current) => ({ ...current, clientType: 'business', organizationId: organization, contactId: chosen }));
          applyVenue(next, organization, null);
        } else if (contact && next.contacts.some((row) => row.id === contact)) {
          setForm((current) => ({ ...current, clientType: 'individual', contactId: contact }));
        }
      }
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : 'Nie udało się wczytać danych kreatora.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { void load(); }, [load]);

  // Nietypowe dni w terminie (święta, długie weekendy) — po zmianie dnia początku albo końca.
  const fromDay = form.start ? warsawDay(form.start) : '';
  const toDay = form.start ? warsawDay(form.end ?? form.start) : '';
  useEffect(() => {
    if (!fromDay) {
      setDays(null);
      return undefined;
    }
    let active = true;
    const timer = setTimeout(() => {
      specialDays(fromDay, toDay).then((value) => { if (active) setDays(value); }).catch(() => { if (active) setDays(null); });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [fromDay, toDay]);

  const contacts = setup?.contacts ?? [];
  const filteredContacts = form.clientType === 'business' && form.organizationId
    ? contacts.filter((contact) => contact.organizationIds.includes(form.organizationId))
    : form.clientType === 'individual' ? contacts.filter((contact) => !contact.organizationIds.length || contact.type === 'individual') : contacts;

  const pickOrganization = (id: string) => {
    const own = contacts.filter((contact) => contact.organizationIds.includes(id));
    update({ organizationId: id, contactId: own.length === 1 ? own[0].id : '' });
    applyVenue(setup, id, form.location);
  };
  /** „Zmień” organizację albo inny typ klienta — lokalizacja wpisana sama z hotelu znika. */
  const clearOrganization = (change: Partial<Form>) => {
    update({ ...change, organizationId: '', contactId: '' });
    applyVenue(setup, '', form.location);
  };

  const pickLocation = (location: LocationOption) => {
    setLocationOpen(false);
    if (form.location?.id === location.id) return;
    update({ location, roomIds: [], stageRoomId: null });
    loadRooms(location.id);
  };

  const category = setup?.categories.find((entry) => entry.id === form.categoryId) ?? null;
  const lockedCategory = category && category.companyLocked && category.companyId ? category : null;
  const categoryHint = (() => {
    if (!category?.companyId || !setup) return null;
    const company = setup.companies.find((entry) => entry.id === category.companyId);
    if (!company) {
      return category.companyLocked
        ? `Eventy z kategorii „${category.name}” realizuje marka, do której nie masz dostępu — poproś administratora o dostęp.`
        : null;
    }
    return category.companyLocked
      ? `Eventy z kategorii „${category.name}” zawsze realizuje ${company.name} — ta marka zostanie zapisana.`
      : `Domyślna marka kategorii „${category.name}”: ${company.name}.`;
  })();
  const pickCategory = (id: string) => {
    const next = setup?.categories.find((entry) => entry.id === id);
    // Kategoria z domyślną marką ustawia firmę realizującą (jak w CRM).
    const company = next?.companyId && setup?.companies.some((entry) => entry.id === next.companyId) ? next.companyId : null;
    update(company ? { categoryId: id, companyId: company } : { categoryId: id });
  };

  const toTop = () => scroll.current?.scrollTo({ y: 0, animated: true });

  /** „Utwórz event” / „Zapisz zmiany” (`handleNext` w kroku 1). */
  const saveDetailsStep = async () => {
    setSaveError(null);
    setSaveDetails(null);
    const local: Record<string, string> = {};
    if (newContact && contactPending) local.contact_person_id = 'Zapisz nową osobę przyciskiem „Dodaj osobę kontaktową” albo zamknij jej formularz.';
    if (!form.start) local.event_date = 'Podaj datę i godzinę rozpoczęcia eventu.';
    if (form.start && form.end && form.end.getTime() <= form.start.getTime()) local.event_end_date = 'Zakończenie musi być późniejsze niż rozpoczęcie eventu.';
    if (Object.keys(local).length) {
      setErrors(local);
      toTop();
      return;
    }
    const outcome = await notice.run('Zapisywanie eventu…', async () => {
      try {
        return { ok: true as const, result: await saveEvent({
          ...(createdId ? { id: createdId } : {}),
          name: form.name, clientType: form.clientType, my_company_id: form.companyId,
          organization_id: form.clientType === 'business' ? form.organizationId : '', contact_person_id: form.contactId, category_id: form.categoryId,
          event_date: form.start ? form.start.toISOString() : '', event_end_date: form.start && form.end ? form.end.toISOString() : '',
          location: form.location ? locationLabel(form.location) : '', location_id: form.location?.id ?? '', location_room_ids: form.roomIds,
          stage_room_id: form.stageRoomId, budget: form.budget, status: form.status, description: form.description,
        }) };
      } catch (cause) {
        return { ok: false as const, cause };
      }
    });
    if (!outcome) return;
    if (!outcome.ok) {
      const { cause } = outcome;
      if (cause instanceof EventFormFailure) {
        const fields = { ...cause.fieldErrors };
        setSaveDetails(fields['save-error'] || null);
        delete fields['save-error'];
        setErrors(fields);
        if (!Object.keys(fields).length) setSaveError(cause.message);
      } else {
        setSaveError(cause instanceof Error && cause.message ? cause.message : 'Serwer nie zapisał eventu. Dane formularza zostały zachowane.');
      }
      toTop();
      return;
    }
    setErrors({});
    if (!createdId) {
      setCreatedId(outcome.result.id);
      notice.notify(outcome.result.notice || 'Event utworzony pomyślnie!', Boolean(outcome.result.notice));
    } else {
      notice.notify('Event zaktualizowany!');
    }
    setStep(2);
  };

  /** „Dodaj osobę kontaktową”: `null` — zapisana i wybrana, inaczej błędy pól (dane zostają w formularzu). */
  const saveContact = async (draft: { firstName: string; lastName: string; email: string; phone: string }): Promise<Record<string, string> | null> => {
    const outcome = await notice.run('Zapisywanie osoby…', async () => {
      try {
        return { ok: true as const, contact: await createContact({ ...draft, clientType: form.clientType, organizationId: form.organizationId }) };
      } catch (cause) {
        return { ok: false as const, cause };
      }
    });
    if (!outcome) return { first_name: 'Nie udało się zapisać osoby kontaktowej. Dane pozostają w formularzu.' };
    if (!outcome.ok) {
      const { cause } = outcome;
      if (cause instanceof EventFormFailure && Object.keys(cause.fieldErrors).length) return cause.fieldErrors;
      return { first_name: cause instanceof Error && cause.message ? cause.message : 'Nie udało się zapisać osoby kontaktowej. Dane pozostają w formularzu.' };
    }
    const { contact } = outcome;
    setSetup((current) => (current ? {
      ...current, contacts: [...current.contacts, contact].sort((a, b) => a.name.localeCompare(b.name, 'pl')),
    } : current));
    update({ contactId: contact.id });
    setNewContact(false);
    setContactPending(false);
    setErrors((current) => { const next = { ...current }; delete next.contact_person_id; return next; });
    notice.notify('Osoba kontaktowa dodana!');
    return null;
  };

  /** Po utworzeniu oferty: budżet eventu z oferty (jak w CRM), dokument oferty (PDF, wysyłka). */
  const offerDone = async (result: OfferWizardCreated) => {
    setOffer(result);
    setOfferWizard((current) => ({ ...current, open: false }));
    notice.notify(result.notReady > 0 ? `${result.message}. Produkty niegotowe do oferty: ${result.notReady}.` : 'Oferta utworzona pomyślnie!', result.notReady > 0);
    if (createdId && await budgetFromOffer(createdId)) notice.notify('Budżet zaktualizowany z oferty');
  };

  const openOfferWizard = () => setOfferWizard((current) => ({ open: true, round: current.round + 1 }));
  const close = () => (navigation.canGoBack() ? navigation.goBack() : undefined);
  /** „Zakończ”: karta nowego eventu (albo od razu jego sprzęt). */
  const finish = (tab?: 'equipment') => {
    const id = createdId;
    close();
    if (id) setTimeout(() => navigateToEvent(id, tab), 0);
  };

  const next = () => {
    if (step === 1) void saveDetailsStep();
    else if (step === STEPS.length) finish();
    else setStep((value) => value + 1);
  };

  // ── Widok ──────────────────────────────────────────────────────────────────────────────────────────────────────────

  if (!setup) {
    return (
      <View style={[styles.screen, styles.center]}>
        {loadError ? (
          <>
            <Feather name="calendar" size={28} color={colors.status.error} />
            <Text style={styles.title}>Nie można otworzyć kreatora</Text>
            <Text style={[styles.muted, styles.centerText]}>{loadError}</Text>
            <SmallButton label="Spróbuj ponownie" icon="refresh-cw" primary onPress={() => void load()} />
          </>
        ) : (
          <>
            <ActivityIndicator color={colors.primary.gold} size="large" />
            <Text style={styles.muted}>Ładowanie…</Text>
          </>
        )}
      </View>
    );
  }

  const field = (key: string) => (errors[key] ? <Text style={styles.fieldError}>{errors[key]}</Text> : null);
  const listedErrors = Object.entries(errors).filter(([key]) => key !== 'save-error').sort(([a], [b]) => a.localeCompare(b));
  const companyOptions: SelectOption[] = setup.companies.map((company) => ({ id: company.id, label: company.name, detail: company.nip ? `NIP ${company.nip}` : undefined }));
  const selectedOrganization = setup.organizations.find((entry) => entry.id === form.organizationId) ?? null;
  const selectedContact = contacts.find((entry) => entry.id === form.contactId) ?? null;
  // W aplikacji alias organizacji; pełna nazwa tylko jako podpowiedź (na fakturach i umowach zostaje pełna).
  const orgName = (entry: { name: string; alias: string | null }) => organizationLabel(entry);

  const header = (
    <View style={styles.header}>
      <View style={styles.headerTop}>
        <Feather name={step === 1 ? 'calendar' : step === 2 ? 'file-text' : 'box'} size={22} color={colors.primary.gold} />
        <Text style={styles.muted}>Krok {step} z {STEPS.length}: {STEPS[step - 1]}</Text>
      </View>
      <View style={styles.steps}>
        {STEPS.map((title, index) => {
          const number = index + 1;
          return (
            <React.Fragment key={title}>
              <View style={styles.step}>
                <View style={[styles.stepNumber, number <= step && styles.stepNumberActive]}>
                  {number < step ? <Feather name="check" size={14} color={colors.background.primary} />
                    : <Text style={[styles.stepNumberText, number <= step && styles.stepNumberTextActive]}>{number}</Text>}
                </View>
                {wide || number === step ? <Text style={[styles.stepLabel, number === step && styles.text]}>{title}</Text> : null}
              </View>
              {number < STEPS.length ? <View style={styles.stepLine} /> : null}
            </React.Fragment>
          );
        })}
      </View>
    </View>
  );

  const clientCard = (value: 'business' | 'individual', title: string, subtitle: string, icon: 'briefcase' | 'user') => {
    const active = form.clientType === value;
    return (
      <TouchableOpacity key={value} onPress={() => { clearOrganization({ clientType: value }); setOrgQuery(''); }}
        style={[styles.typeCard, active && styles.typeCardActive]} accessibilityRole="radio" accessibilityState={{ selected: active }}>
        <Feather name={icon} size={22} color={active ? colors.primary.gold : colors.text.tertiary} />
        <Text style={styles.cardTitle}>{title}</Text>
        <Text style={styles.muted}>{subtitle}</Text>
      </TouchableOpacity>
    );
  };

  const details = (
    <View style={styles.section}>
      {listedErrors.length ? (
        <View style={[styles.box, styles.errorBox]}>
          <Text style={styles.errorTitle}>Popraw poniższe pola przed zapisem eventu:</Text>
          {listedErrors.map(([key, value]) => <Text key={key} style={styles.errorText}>• {value}</Text>)}
        </View>
      ) : null}
      {saveError ? (
        <View style={[styles.box, styles.errorBox]}>
          <Text style={styles.errorText}>{saveError}</Text>
          {saveDetails ? (
            <>
              <TouchableOpacity onPress={() => setDetailsOpen((value) => !value)} accessibilityRole="button">
                <Text style={styles.link}>{detailsOpen ? 'Ukryj szczegóły dla administratora' : 'Szczegóły dla administratora'}</Text>
              </TouchableOpacity>
              {detailsOpen ? <Text selectable style={styles.muted}>{saveDetails}</Text> : null}
            </>
          ) : null}
        </View>
      ) : null}
      <View style={styles.info}>
        <Feather name="info" size={16} color={tone('#60a5fa')} />
        <View style={styles.flex}>
          <Text style={styles.cardTitle}>Podstawowe informacje o evencie</Text>
          <Text style={styles.muted}>Wypełnij wymagane pola. Po utworzeniu eventu będziesz mógł dodać szczegóły takie jak oferta, sprzęt, zespół i logistyka.</Text>
        </View>
      </View>

      <Label>Firma realizująca</Label>
      <SelectField value={form.companyId} options={companyOptions} onChange={(companyId) => update({ companyId })} disabled={Boolean(lockedCategory)}
        placeholder={setup.companies.length ? 'Wybierz firmę' : 'Brak dostępnych firm'} />
      {field('my_company_id')}

      <Label>Nazwa eventu *</Label>
      <TextInput value={form.name} onChangeText={(name) => update({ name })} style={kit.input} placeholder="np. Konferencja Tech Summit 2025"
        placeholderTextColor={colors.text.tertiary} />
      {field('name')}

      <Label>Typ klienta *</Label>
      <View style={styles.typeRow}>
        {clientCard('business', 'Businessowy', 'Firmy, agencje, organizacje', 'briefcase')}
        {clientCard('individual', 'Indywidualny', 'Prywatny, wesela', 'user')}
      </View>
      {field('clientType')}

      {form.clientType === 'business' ? (
        <>
          <Label>Organizacja</Label>
          {selectedOrganization ? (
            <View style={styles.chosen}>
              <Feather name="briefcase" size={18} color={colors.primary.gold} />
              <Text style={[styles.text, styles.flex]}>{orgName(selectedOrganization)}</Text>
              <TouchableOpacity onPress={() => clearOrganization({})} hitSlop={8}><Text style={styles.link}>Zmień</Text></TouchableOpacity>
            </View>
          ) : (
            <>
              <View style={styles.search}>
                <Feather name="search" size={16} color={colors.text.tertiary} />
                <TextInput value={orgQuery} onChangeText={setOrgQuery} style={styles.searchInput} placeholder="Wyszukaj organizację po aliasie lub nazwie…"
                  placeholderTextColor={colors.text.tertiary} autoCorrect={false} />
              </View>
              <SelectList searchable={false} maxHeight={260} selected={[]} onToggle={pickOrganization} emptyText="Brak pasujących organizacji"
                options={setup.organizations
                  .filter((entry) => organizationMatches(entry, orgQuery))
                  .slice(0, 80).map((entry) => ({ id: entry.id, label: orgName(entry), detail: organizationFullNameHint(entry) || undefined }))} />
            </>
          )}
          {field('organization_id')}
          {form.organizationId ? (
            <>
              <View style={kit.between}>
                <Label>Osoba kontaktowa</Label>
                {!newContact ? <SmallButton label="Dodaj nową" icon="user-plus" onPress={() => setNewContact(true)} /> : null}
              </View>
              <SelectField value={form.contactId} onChange={(contactId) => update({ contactId })} placeholder="Wybierz kontakt" emptyText="Organizacja nie ma osób kontaktowych."
                options={[{ id: '', label: 'Bez osoby kontaktowej' }, ...filteredContacts.map((contact) => ({ id: contact.id, label: contact.name }))]} />
              {filteredContacts.length === 1 && form.contactId ? <Text style={styles.success}>✓ Automatycznie wybrano jedyną osobę kontaktową</Text> : null}
              {field('contact_person_id')}
            </>
          ) : null}
        </>
      ) : form.clientType === 'individual' ? (
        <>
          <View style={kit.between}>
            <Label>Osoba kontaktowa</Label>
            {!newContact ? <SmallButton label="Dodaj nową" icon="user-plus" onPress={() => setNewContact(true)} /> : null}
          </View>
          {selectedContact ? (
            <View style={styles.chosen}>
              <Feather name="user" size={18} color={colors.primary.gold} />
              <Text style={[styles.text, styles.flex]}>{selectedContact.name}</Text>
              <TouchableOpacity onPress={() => update({ contactId: '' })} hitSlop={8}><Text style={styles.link}>Zmień</Text></TouchableOpacity>
            </View>
          ) : (
            <SelectList searchable maxHeight={280} selected={[]} onToggle={(contactId) => update({ contactId })} emptyText="Brak pasujących kontaktów"
              options={filteredContacts.map((contact) => ({ id: contact.id, label: contact.name }))} />
          )}
          {field('contact_person_id')}
        </>
      ) : null}
      {newContact ? (
        <NewContactForm onClose={() => { setNewContact(false); setContactPending(false); }} onPending={setContactPending} onSave={saveContact} busy={Boolean(notice.busy)} />
      ) : null}

      <Label>Kategoria</Label>
      <SelectField value={form.categoryId} onChange={pickCategory} placeholder="Wybierz kategorię"
        options={[{ id: '', label: 'Bez kategorii' }, ...setup.categories.map((entry) => ({ id: entry.id, label: entry.name }))]} />
      {categoryHint ? <Text style={styles.accentText}>{categoryHint}</Text> : null}
      {field('category_id')}

      <View style={styles.fieldRow}>
        <View style={styles.field}>
          <Label>Data rozpoczęcia *</Label>
          {form.start ? (
            <DateTimeField value={form.start} onChange={(start) => update({ start, end: form.end && form.end.getTime() <= start.getTime() ? new Date(start.getTime() + 6 * HOUR) : form.end })} />
          ) : (
            <View style={kit.row}><SmallButton label="Wybierz datę i godzinę" icon="calendar" onPress={() => update({ start: suggestedStart() })} /></View>
          )}
          {field('event_date')}
        </View>
        <View style={styles.field}>
          <Label>Data zakończenia</Label>
          {form.end ? (
            <View style={kit.row}>
              <DateTimeField value={form.end} minimum={form.start ?? undefined} onChange={(end) => update({ end })} />
              <TouchableOpacity onPress={() => update({ end: null })} style={styles.iconButton} accessibilityLabel="Bez daty zakończenia">
                <Feather name="x-circle" size={20} color={colors.text.tertiary} />
              </TouchableOpacity>
            </View>
          ) : (
            <View style={kit.row}>
              <SmallButton label="Dodaj datę zakończenia" icon="plus" onPress={() => update({ end: new Date((form.start ?? suggestedStart()).getTime() + 6 * HOUR) })} />
            </View>
          )}
          {field('event_end_date')}
        </View>
      </View>
      {days?.days.length ? (
        <View style={styles.gapSm}>
          {days.days.map((day) => {
            const color = day.tone === 'danger' ? colors.status.error : day.tone === 'warning' ? tone('#fbbf24') : tone('#60a5fa');
            return (
              <View key={day.date} style={[styles.dayNotice, { backgroundColor: withAlpha(color, 0.1) }]}>
                <Feather name={day.tone === 'danger' ? 'alert-octagon' : day.tone === 'warning' ? 'alert-triangle' : 'info'} size={14} color={color} />
                <Text style={[styles.dayText, { color }]}>{day.message}</Text>
              </View>
            );
          })}
          {days.more > 0 ? <Text style={styles.hint}>…i jeszcze {days.more} nietypowych dni w tym zakresie.</Text> : null}
        </View>
      ) : null}

      <Label>Lokalizacja *</Label>
      <TouchableOpacity onPress={() => setLocationOpen(true)} style={[kit.selectField, (errors.location || errors.location_id) && styles.fieldInvalid]} accessibilityRole="button">
        <Feather name="map-pin" size={18} color={form.location ? colors.primary.gold : colors.text.tertiary} />
        <View style={styles.flex}>
          <Text style={form.location ? styles.text : styles.muted} numberOfLines={2}>{form.location ? locationLabel(form.location) : 'Wybierz z listy lub wyszukaj nową lokalizację...'}</Text>
          {form.location?.address ? <Text style={styles.muted} numberOfLines={1}>{form.location.address}</Text> : null}
        </View>
        <Feather name="chevron-right" size={18} color={colors.text.tertiary} />
      </TouchableOpacity>
      {field('location') ?? field('location_id')}
      {rooms ? (
        rooms.error ? <Text style={styles.errorText}>Nie udało się pobrać sal wybranego obiektu. Wybierz obiekt ponownie lub odśwież formularz.</Text>
          : rooms.rooms.length ? (
            <View style={styles.box}>
              <Text style={styles.cardTitle}>Sale realizacji</Text>
              <Text style={styles.muted}>Wybierz używane sale, także połączone, i wskaż miejsce sceny lub DJ-a.</Text>
              <SelectList multiple searchable={false} maxHeight={320} selected={form.roomIds}
                options={rooms.rooms.map((room) => ({ id: room.id, label: room.name, detail: room.notes || undefined }))}
                onToggle={(id) => setForm((current) => {
                  const roomIds = current.roomIds.includes(id) ? current.roomIds.filter((room) => room !== id) : [...current.roomIds, id];
                  return { ...current, roomIds, stageRoomId: current.stageRoomId && roomIds.includes(current.stageRoomId) ? current.stageRoomId : null };
                })} />
              {form.roomIds.length ? (
                <>
                  <Label>Scena / DJ</Label>
                  <SelectField value={form.stageRoomId ?? ''} onChange={(id) => update({ stageRoomId: id || null })}
                    options={[{ id: '', label: 'Do ustalenia' }, ...rooms.rooms.filter((room) => form.roomIds.includes(room.id)).map((room) => ({ id: room.id, label: room.name }))]} />
                </>
              ) : null}
            </View>
          ) : null
      ) : form.location ? <ActivityIndicator color={colors.primary.gold} /> : null}
      {field('location_room_ids') ?? field('stage_room_id')}
      <Text style={styles.hint}>Wybierz z zapisanych lokalizacji lub wyszukaj nową w Google Maps</Text>

      <View style={styles.fieldRow}>
        <View style={styles.field}>
          <Label>Budżet (PLN)</Label>
          <TextInput value={form.budget} onChangeText={(budget) => update({ budget })} style={kit.input} keyboardType="decimal-pad" placeholder="0"
            placeholderTextColor={colors.text.tertiary} />
          {field('budget')}
        </View>
        <View style={styles.field}>
          <Label>Status</Label>
          <SelectField value={form.status} onChange={(status) => update({ status })} options={EVENT_STATUSES.map((entry) => ({ id: entry.id, label: entry.label }))} />
          {field('status')}
        </View>
      </View>

      <Label>Opis</Label>
      <TextInput value={form.description} onChangeText={(description) => update({ description })} style={[kit.input, kit.multiline]} multiline
        placeholder="Dodatkowe informacje o evencie..." placeholderTextColor={colors.text.tertiary} textAlignVertical="top" />
    </View>
  );

  const offerStep = offer && createdId ? (
    <View style={[styles.section, styles.narrow]}>
      <OfferResultPanel offerId={offer.id} number={offer.number} autoGenerate notice={notice}
        onShowPdf={(url, title) => openPdf(navigation, url, title)}
        headline={(
          <>
            <Feather name="check-circle" size={26} color={colors.primary.gold} />
            <Text style={styles.title}>Oferta {offer.number} jest gotowa</Text>
            <Text style={styles.muted}>{offer.message}. Budżet eventu uzupełnia się z oferty.</Text>
          </>
        )}
        actions={(
          <>
            <TouchableOpacity onPress={() => navigation.navigate('Offer', { offerId: offer.id })} style={styles.secondary} accessibilityRole="button">
              <Feather name="file-text" size={18} color={colors.primary.gold} />
              <Text style={styles.secondaryText}>Strona oferty — założenia z AI, status, pozycje</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={openOfferWizard} style={styles.secondary} accessibilityRole="button">
              <Feather name="plus" size={18} color={colors.primary.gold} />
              <Text style={styles.secondaryText}>Utwórz kolejną ofertę</Text>
            </TouchableOpacity>
          </>
        )} />
    </View>
  ) : (
    <View style={[styles.section, styles.narrow]}>
      <TouchableOpacity onPress={openOfferWizard} disabled={!canOfferWizard || !createdId}
        style={[styles.offerCard, (!canOfferWizard || !createdId) && kit.disabled]} accessibilityRole="button">
        <Feather name="file-plus" size={22} color={tone('#60a5fa')} />
        <Text style={[styles.offerText, styles.flex]}>Utwórz ofertę dla tego eventu (otwiera kreator oferty)</Text>
        <Feather name="chevron-right" size={20} color={tone('#60a5fa')} />
      </TouchableOpacity>
      <Text style={styles.muted}>{canOfferWizard ? 'Te szczegóły możesz dodać później ze strony eventu (zakładka „Oferty”).'
        : 'Kreator oferty wymaga dostępu do ofert. Ofertę dodasz później ze strony eventu.'}</Text>
    </View>
  );

  const equipmentStep = (
    <View style={[styles.section, styles.narrow]}>
      <View style={[styles.box, styles.row]}>
        <Feather name="box" size={22} color={colors.primary.gold} />
        <View style={[styles.flex, styles.gapSm]}>
          <Text style={styles.title}>Sprzęt eventu</Text>
          <Text style={styles.muted}>{offer
            ? 'Sprzęt z produktów oferty został dodany do eventu automatycznie. Pozostały sprzęt dodasz w karcie eventu — zakładka „Sprzęt”.'
            : 'Sprzęt dodasz w karcie eventu — zakładka „Sprzęt” (z kontrolą dostępności w terminie). Sprzęt z produktów oferty dodaje się automatycznie.'}</Text>
          <View style={kit.row}><SmallButton label="Otwórz sprzęt eventu" icon="box" primary disabled={!createdId} onPress={() => finish('equipment')} /></View>
        </View>
      </View>
    </View>
  );

  const footer = (
    <View style={styles.footer}>
      {step > 1 ? <SmallButton label="Wstecz" icon="chevron-left" disabled={Boolean(notice.busy)} onPress={() => setStep((value) => Math.max(1, value - 1))} /> : null}
      <View style={styles.flex} />
      <SmallButton label="Anuluj" icon="x" disabled={Boolean(notice.busy)} onPress={close} />
      {step > 1 ? <SmallButton label="Pomiń" icon="skip-forward" disabled={Boolean(notice.busy)} onPress={() => (step < STEPS.length ? setStep(step + 1) : finish())} /> : null}
      <TouchableOpacity onPress={next} disabled={Boolean(notice.busy)} style={[kit.primary, Boolean(notice.busy) && kit.disabled]} accessibilityRole="button">
        <Text style={kit.primaryText}>{step === 1 ? (createdId ? 'Zapisz zmiany' : 'Utwórz event') : step === STEPS.length ? 'Zakończ' : 'Dalej'}</Text>
        <Feather name={step === STEPS.length ? 'check' : 'chevron-right'} size={18} color={colors.background.primary} />
      </TouchableOpacity>
    </View>
  );

  return (
    <View style={styles.screen}>
      {step === 2 && offerWizard.open && createdId ? (
        <OfferWizardFlow key={`${createdId}:${offerWizard.round}`} eventId={createdId} notice={notice} cancelLabel="Wróć"
          onCancel={() => setOfferWizard((current) => ({ ...current, open: false }))} onCreated={(result) => void offerDone(result)} />
      ) : (
        <>
          {header}
          <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}>
            <ScrollView ref={scroll} contentContainerStyle={[styles.content, wide && styles.contentWide]} keyboardShouldPersistTaps="handled">
              {step === 1 ? details : step === 2 ? offerStep : equipmentStep}
            </ScrollView>
            {footer}
          </KeyboardAvoidingView>
        </>
      )}
      <NoticeScope value={notice.scope}>
        <LocationSheet visible={locationOpen} locations={setup.locations} selectedId={form.location?.id ?? null} notice={notice}
          onClose={() => setLocationOpen(false)} onPick={pickLocation}
          onAdded={(location) => {
            setSetup((current) => (current ? { ...current, locations: [location, ...current.locations.filter((entry) => entry.id !== location.id)] } : current));
            notice.notify('Lokalizacja została dodana');
            pickLocation(location);
          }} />
      </NoticeScope>
      {notice.overlay}
    </View>
  );
}

/** „Nowa osoba kontaktowa” — własne pola (wpisywanie nie przelicza całego kreatora); `onPending` — w polach jest tekst. */
function NewContactForm({ onClose, onPending, onSave, busy }: {
  onClose: () => void; onPending: (pending: boolean) => void; busy: boolean;
  onSave: (draft: { firstName: string; lastName: string; email: string; phone: string }) => Promise<Record<string, string> | null>;
}) {
  const [draft, setDraft] = useState({ firstName: '', lastName: '', email: '', phone: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const filled = Object.values(draft).some((value) => value.trim());
  useEffect(() => { onPending(filled); }, [filled, onPending]);
  const submit = async () => {
    const local: Record<string, string> = {};
    if (!draft.firstName.trim()) local.first_name = 'Wpisz imię osoby kontaktowej.';
    if (!draft.lastName.trim()) local.last_name = 'Wpisz nazwisko osoby kontaktowej.';
    setErrors(local);
    if (Object.keys(local).length) return;
    const failed = await onSave({ firstName: draft.firstName.trim(), lastName: draft.lastName.trim(), email: draft.email.trim(), phone: draft.phone.trim() });
    if (failed) setErrors(failed);
  };
  const input = (key: keyof typeof draft, error: string, label: string, extra: Partial<React.ComponentProps<typeof TextInput>> = {}) => (
    <View style={styles.field}>
      <Label>{label}</Label>
      <TextInput value={draft[key]} onChangeText={(value) => setDraft((current) => ({ ...current, [key]: value }))} style={kit.input}
        placeholderTextColor={colors.text.tertiary} {...extra} />
      {errors[error] ? <Text style={styles.fieldError}>{errors[error]}</Text> : null}
    </View>
  );
  return (
    <View style={styles.box}>
      <View style={kit.between}>
        <Text style={styles.cardTitle}>Nowa osoba kontaktowa</Text>
        <TouchableOpacity onPress={onClose} style={styles.iconButton} accessibilityLabel="Zamknij formularz nowej osoby">
          <Feather name="x" size={20} color={colors.text.tertiary} />
        </TouchableOpacity>
      </View>
      <View style={styles.fieldRow}>
        {input('firstName', 'first_name', 'Imię *', { autoCapitalize: 'words' })}
        {input('lastName', 'last_name', 'Nazwisko *', { autoCapitalize: 'words' })}
      </View>
      <View style={styles.fieldRow}>
        {input('email', 'email', 'E-mail', { keyboardType: 'email-address', autoCapitalize: 'none', autoCorrect: false })}
        {input('phone', 'phone', 'Telefon', { keyboardType: 'phone-pad' })}
      </View>
      <View style={kit.row}>
        <SmallButton label={busy ? 'Zapisywanie osoby…' : 'Dodaj osobę kontaktową'} icon="user-plus" primary disabled={busy} onPress={() => void submit()} />
      </View>
    </View>
  );
}

/** Lokalizacja: zapisane (z wyszukiwaniem) albo nowa z Map Google — zapis od razu w bazie lokalizacji. */
function LocationSheet({ visible, locations, selectedId, notice, onClose, onPick, onAdded }: {
  visible: boolean; locations: LocationOption[]; selectedId: string | null; notice: ReturnType<typeof useNotice>;
  onClose: () => void; onPick: (location: LocationOption) => void; onAdded: (location: LocationOption) => void;
}) {
  const [mode, setMode] = useState<'list' | 'new'>('list');
  const [query, setQuery] = useState('');
  const [predictions, setPredictions] = useState<PlacePrediction[]>([]);
  const [searching, setSearching] = useState(false);
  const session = useRef(newSession());
  const version = useRef(0);

  useEffect(() => {
    if (!visible) return;
    setMode('list');
    setQuery('');
    setPredictions([]);
    session.current = newSession();
  }, [visible]);

  // Wyszukiwarka miejsc Google (Polska, po polsku) — z opóźnieniem, ostatnie zapytanie wygrywa.
  useEffect(() => {
    if (!visible || mode !== 'new') return undefined;
    const input = query.trim();
    const current = ++version.current;
    if (input.length < 3) {
      setPredictions([]);
      setSearching(false);
      return undefined;
    }
    setSearching(true);
    const timer = setTimeout(() => {
      searchPlaces(input, session.current)
        .then((rows) => { if (current === version.current) setPredictions(rows); })
        .catch((cause) => { if (current === version.current) notice.notify(cause instanceof Error ? cause.message : 'Nie udało się wyszukać miejsca.', true); })
        .finally(() => { if (current === version.current) setSearching(false); });
    }, 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, mode, visible]);

  const add = async (prediction: PlacePrediction) => {
    const created = await notice.run('Dodawanie lokalizacji…', () => addPlace(prediction, session.current));
    if (!created) return;
    session.current = newSession();
    onAdded(created);
  };

  const options: SelectOption[] = locations.map((location) => ({
    id: location.id, label: location.name,
    detail: [location.address, [location.city, location.postalCode].filter(Boolean).join(' ')].filter((part) => part && part.trim()).join(', ') || location.formattedAddress || undefined,
  }));

  return (
    <Sheet visible={visible} title="Lokalizacja eventu" width={620} onClose={onClose}
      footer={mode === 'list'
        ? <SmallButton label="Zamknij" icon="x" onPress={onClose} />
        : <SmallButton label="Wróć do listy" icon="chevron-left" onPress={() => setMode('list')} />}>
      {mode === 'list' ? (
        <>
          <View style={kit.between}>
            <Text style={styles.muted}>Twoje lokalizacje ({locations.length})</Text>
            <SmallButton icon="plus" label="Dodaj nową" onPress={() => setMode('new')} />
          </View>
          <SelectList options={options} selected={selectedId ? [selectedId] : []} searchable maxHeight={420} emptyText="Brak zapisanych lokalizacji"
            onToggle={(id) => { const location = locations.find((entry) => entry.id === id); if (location) onPick(location); }} />
        </>
      ) : (
        <>
          <Label>Wyszukaj miejsce (Mapy Google)</Label>
          <TextInput value={query} onChangeText={setQuery} style={kit.input} placeholder="Nazwa obiektu albo adres…" placeholderTextColor={colors.text.tertiary}
            autoFocus autoCorrect={false} />
          {searching ? <ActivityIndicator color={colors.primary.gold} /> : null}
          {!searching && query.trim().length >= 3 && !predictions.length ? <Text style={styles.muted}>Brak wyników.</Text> : null}
          {predictions.map((prediction) => (
            <TouchableOpacity key={prediction.placeId} style={styles.option} onPress={() => void add(prediction)} accessibilityRole="button">
              <Feather name="map-pin" size={16} color={colors.primary.gold} />
              <View style={styles.flex}>
                <Text style={styles.text}>{prediction.main}</Text>
                {prediction.secondary ? <Text style={styles.muted}>{prediction.secondary}</Text> : null}
              </View>
              <Feather name="plus" size={16} color={colors.primary.gold} />
            </TouchableOpacity>
          ))}
          <Text style={styles.muted}>Wybrane miejsce zapisuje się jako nowa lokalizacja (adres, współrzędne, link do mapy) i od razu jest wybrane dla eventu.</Text>
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background.primary },
  flex: { flex: 1 },
  gapSm: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  center: { alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  centerText: { textAlign: 'center' },
  header: { gap: spacing.sm, paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border.default },
  headerTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  steps: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  step: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepNumber: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: glow(0.08) },
  stepNumberActive: { backgroundColor: colors.primary.gold },
  stepNumberText: { color: colors.text.secondary, fontSize: 13, fontWeight: '600' },
  stepNumberTextActive: { color: colors.background.primary },
  stepLabel: { color: colors.text.tertiary, fontSize: 14 },
  stepLine: { flex: 1, height: 1, minWidth: 12, backgroundColor: colors.border.default },
  content: { padding: spacing.md, paddingBottom: spacing.xl },
  contentWide: { paddingHorizontal: spacing.xl },
  section: { gap: spacing.sm, width: '100%', maxWidth: 860, alignSelf: 'center' },
  narrow: { maxWidth: 720 },
  footer: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    borderTopWidth: 1, borderTopColor: colors.border.default, backgroundColor: colors.background.secondary,
  },
  title: { color: colors.text.primary, fontFamily: typography.fontFamilies.heading, textTransform: 'uppercase', fontSize: 16, fontWeight: '400' },
  cardTitle: { color: colors.text.primary, fontSize: 15, fontWeight: '600' },
  text: { color: colors.text.primary, fontSize: 15 },
  muted: { color: colors.text.tertiary, fontSize: 13 },
  hint: { color: colors.text.tertiary, fontSize: 12 },
  link: { color: colors.primary.gold, fontSize: 14 },
  accentText: { color: colors.primary.gold, fontSize: 13 },
  success: { color: colors.status.success, fontSize: 13 },
  fieldError: { color: colors.status.error, fontSize: 13 },
  fieldInvalid: { borderColor: colors.status.error },
  errorTitle: { color: colors.status.error, fontSize: 14, fontWeight: '600' },
  errorText: { color: colors.status.error, fontSize: 14 },
  box: { gap: spacing.sm, padding: spacing.md, borderRadius: 12, backgroundColor: shade(0.15), borderWidth: 1, borderColor: colors.border.default },
  errorBox: { backgroundColor: 'rgba(239,68,68,0.08)', borderColor: colors.status.error },
  info: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, padding: spacing.md, borderRadius: 12, backgroundColor: 'rgba(59,130,246,0.08)' },
  typeRow: { flexDirection: 'row', gap: spacing.sm },
  typeCard: { flex: 1, alignItems: 'center', gap: 4, padding: spacing.md, borderRadius: 12, borderWidth: 1, borderColor: glow(0.15), backgroundColor: glow(0.02) },
  typeCardActive: { borderColor: colors.primary.gold, backgroundColor: glow(0.08) },
  chosen: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48, paddingHorizontal: spacing.md, borderRadius: 12,
    backgroundColor: glow(0.05), borderWidth: 1, borderColor: withAlpha(colors.primary.gold, 0.4),
  },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48, paddingHorizontal: spacing.md, borderRadius: 12,
    backgroundColor: shade(0.25), borderWidth: 1, borderColor: glow(0.1),
  },
  searchInput: { flex: 1, minHeight: 46, color: colors.text.primary, fontSize: 15 },
  fieldRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  field: { flexGrow: 1, flexBasis: 220, gap: 4 },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  dayNotice: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10 },
  dayText: { flex: 1, fontSize: 13 },
  offerCard: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 64, padding: spacing.md, borderRadius: 12,
    backgroundColor: 'rgba(59,130,246,0.08)', borderWidth: 1, borderColor: 'rgba(59,130,246,0.25)',
  },
  offerText: { color: tone('#93c5fd'), fontSize: 15, fontWeight: '500' },
  secondary: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 50, borderRadius: 12,
    borderWidth: 1, borderColor: withAlpha(colors.primary.gold, 0.4), backgroundColor: glow(0.03),
  },
  secondaryText: { color: colors.primary.gold, fontSize: 15, fontWeight: '600' },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 52, paddingHorizontal: spacing.sm, borderRadius: 10, backgroundColor: glow(0.04) },
});
