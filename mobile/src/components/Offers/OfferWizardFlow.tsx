import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, FlatList, Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View,
  useWindowDimensions,
} from 'react-native';
import { Feather } from '@expo/vector-icons';

import ShowcaseConfigurator, { type ShowcaseConfiguratorTarget } from '../ShowcaseConfigurator';
import { AssumptionCards } from './OfferAssumptionsEditor';
import { Chip, DayField, Label, NoticeScope, Segmented, SelectList, Sheet, SheetActions, SmallButton, kit, useNotice } from '../Inquiries/InquiryKit';
import {
  amount, configureModular, emptyDraft, isTransient, wizardAssumptionsAI, wizardContact, wizardCreate, wizardPreview, wizardSetup, wizardSuggest,
  type WizardAudience, type WizardItem, type WizardPackage, type WizardPreview, type WizardProduct, type WizardSetup, type WizardSuggestion,
  type WizardSuggestions, type WizardVariant,
} from '../../lib/offerWizardApi';
import { saveAssumptions } from '../../lib/offersApi';
import {
  EVENT_ASSUMPTION_AI_INSTRUCTIONS_MAX_LENGTH, EVENT_GOAL_MAX_LENGTH, normalizeEventAssumptionItems, syncGuestCountAssumptions,
  type EventAssumptionItem, type EventAssumptionKey,
} from '../../lib/eventAssumptions';
import type { ShowcaseOfferConfiguration } from '../../lib/showcaseShared';
import { colors, glow, shade, spacing, tone, typography, withAlpha } from '../../theme';

/*
 * Kreator oferty dla eventu w telefonie i na tablecie — 1:1 z kreatorem w CRM (`OfferWizard`) i na Macu (`OfferWizardSheet`):
 * 1. Wybór klienta (gdy event nie ma klienta): organizacja albo osoba prywatna, „Dodaj nowego klienta”.
 * 2. Dane podstawowe: dane z eventu, numer oferty (pusty — automatyczny OF/RRRR/MM/NNN), liczba osób i stoły, miejsce,
 *    ważność, założenia (trzy karty do PDF) i cel eventu z „Zaproponuj z AI” (`wizardAssumptionsAI`), notatki.
 * 3. Katalog produktów: „Podpowiedzi AI” (`wizardSuggest` — produkty z katalogu dobrane do eventu z zakresem, ilością
 *    i uzasadnieniem, pytania do klienta, wskazówki), wyszukiwarka, kategorie, pakiety albo elementy (warianty) z cenami,
 *    produkty z konfiguratorem (scena, LED — konfigurator dotykowy jak w „Ofercie ze spotkania”), gotowość produktu do oferty,
 *    braki sprzętu w terminie.
 * 4. Pozycje i podsumowanie: ilość, dni, cena (z dodatkami), pozycje własne, cena docelowa / rabat, VAT i brutto.
 * Wycenę, braki sprzętu i utworzenie oferty liczy serwer (`/bridge/native/v1/offers` — `wizardPreview`, `wizardCreate`),
 * jak na Macu: podgląd po każdej zmianie (250 ms), przy chwilowej niedostępności serwera jedna ponowna próba; przy brakach
 * sprzętu — potwierdzenie „Utwórz mimo to” (event oznaczony brakami sprzętowymi).
 * Ekran nadrzędny montuje kreator z `key={eventId}` (nowy event — nowy szkic).
 */

type Notice = ReturnType<typeof useNotice>;
export type OfferWizardCreated = { id: string; number: string; message: string; notReady: number };

type Choice = {
  id: string; name: string; priceNet: number; scope: string; bonus: string; quoteOnly: boolean;
  variant: WizardVariant | null; pack: WizardPackage | null;
};

const STEPS: Array<{ id: number; label: string }> = [
  { id: 1, label: 'Wybór klienta' }, { id: 2, label: 'Dane podstawowe' }, { id: 3, label: 'Katalog produktów' }, { id: 4, label: 'Pozycje i podsumowanie' },
];

const parseNumber = (value: string): number | null => {
  const clean = value.replace(/\s/g, '').replace(',', '.');
  if (!clean) return null;
  const number = Number(clean);
  return Number.isFinite(number) ? number : null;
};
const shown = (value: number | null) => (value == null ? '' : String(Math.round(value * 100) / 100).replace('.', ','));
const plain = (value: number) => new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 2 }).format(Number.isFinite(value) ? value : 0);
const warsawDay = (value: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit' }).format(value);
const dayTime = (value: string) => {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return value;
  return new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(new Date(time));
};
const newKey = () => `temp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(() => resolve(), ms); });
const quoteOnly = (pack: WizardPackage) => pack.priceOnRequest && pack.priceNet <= 0;

/** Pole liczby (przecinek albo kropka); puste — `null`. */
function NumberField({ value, onChange, placeholder, suffix, editable = true }: {
  value: number | null; onChange: (value: number | null) => void; placeholder?: string; suffix?: string; editable?: boolean;
}) {
  const [text, setText] = useState(shown(value));
  useEffect(() => {
    setText((current) => (parseNumber(current) === value ? current : shown(value)));
  }, [value]);
  return (
    <View style={styles.numberField}>
      <TextInput value={text} editable={editable} keyboardType="decimal-pad" placeholder={placeholder} placeholderTextColor={colors.text.tertiary}
        style={[kit.input, styles.flex, !editable && kit.disabled]}
        onChangeText={(next) => { setText(next); onChange(parseNumber(next)); }} />
      {suffix ? <Text style={styles.suffix}>{suffix}</Text> : null}
    </View>
  );
}

export function OfferWizardFlow({ eventId, notice, onCreated, onCancel, cancelLabel = 'Anuluj' }: {
  eventId: string;
  notice: Notice;
  onCreated: (result: OfferWizardCreated) => void;
  /** Pierwszy krok — „Anuluj” (zamknięcie kreatora) zamiast „Wstecz”. */
  onCancel?: () => void;
  cancelLabel?: string;
}) {
  const { width } = useWindowDimensions();
  const wide = width >= 760;
  const [setup, setSetup] = useState<WizardSetup | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState(1);
  const [clientType, setClientType] = useState<'business' | 'individual'>('business');
  const [organizationId, setOrganizationId] = useState('');
  const [contactId, setContactId] = useState('');
  const [contacts, setContacts] = useState<WizardSetup['contacts']>([]);
  const [fields, setFields] = useState({ offerNumber: '', validUntil: '', location: '', goal: '', notes: '' });
  const [audience, setAudience] = useState<WizardAudience>({ guestCount: null, guestsPerTable: 10, tableCount: null });
  const [items, setItems] = useState<WizardItem[]>([]);
  const [targetNet, setTargetNet] = useState<number | null>(null);
  const [preview, setPreview] = useState<WizardPreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [modes, setModes] = useState<Record<string, 'packages' | 'elements'>>({});
  const [configTarget, setConfigTarget] = useState<ShowcaseConfiguratorTarget | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  /** Karty założeń do PDF (`null` — oferta weźmie opis eventu jak w CRM), zapisywane zaraz po utworzeniu oferty. */
  const [assumptions, setAssumptions] = useState<EventAssumptionItem[] | null>(null);
  const [assumptionAI, setAssumptionAI] = useState({ open: false, instructions: '', withGoal: true });
  const [aiSources, setAiSources] = useState<string | null>(null);
  const [suggest, setSuggest] = useState<{ open: boolean; instructions: string; result: WizardSuggestions | null }>({ open: false, instructions: '', result: null });
  const warnConflicts = useRef(false);
  const revision = useRef(0);
  /** Cena z kalkulatora zestawów (scena, LED) — „Użyj ceny z kalkulatora” po wpisaniu własnej ceny. */
  const calculator = useRef<Record<string, number>>({});

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const next = await wizardSetup(eventId);
      setClientType(next.clientType);
      setOrganizationId(next.organizationId);
      setContactId(next.contactId);
      setContacts(next.contacts);
      setFields((current) => ({ ...current, location: next.location }));
      setStep(next.initialStep);
      setSetup(next);
    } catch (cause) {
      setLoadError(cause instanceof Error && cause.message ? cause.message
        : 'Nie udało się pobrać danych eventu. Spróbuj ponownie, aby uzupełnić ofertę zapisanymi informacjami.');
    }
  }, [eventId]);

  useEffect(() => { void load(); }, [load]);

  // Podgląd wyceny po każdej zmianie (jak `schedulePreview` na Macu).
  useEffect(() => {
    if (!setup) return undefined;
    const current = ++revision.current;
    setPreviewing(true);
    const timer = setTimeout(() => {
      void (async () => {
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            const next = await wizardPreview(eventId, items, audience, targetNet);
            if (current !== revision.current) return;
            setPreview(next);
            setPreviewError(null);
            if (warnConflicts.current && next.conflicts.length) notice.notify('Uwaga: braki sprzętu w terminie eventu. Zobacz szczegóły w podsumowaniu.', true);
            warnConflicts.current = false;
            break;
          } catch (cause) {
            if (current !== revision.current) return;
            if (attempt === 0 && isTransient(cause)) {
              await sleep(1500);
              if (current !== revision.current) return;
              continue;
            }
            setPreviewError(cause instanceof Error ? cause.message : 'Nie udało się przeliczyć oferty.');
          }
        }
        if (current === revision.current) setPreviewing(false);
      })();
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setup, eventId, items, audience, targetNet, retry]);

  /** Liczba osób do karty „Liczba gości” (tylko liczba całkowita, jak w CRM). */
  const guests = audience.guestCount != null && Number.isInteger(audience.guestCount) && audience.guestCount >= 1 ? audience.guestCount : null;
  useEffect(() => {
    setAssumptions((current) => (current ? syncGuestCountAssumptions(current, guests) : current));
  }, [guests]);

  const products = useMemo(() => new Map((setup?.products || []).map((product) => [product.id, product])), [setup]);
  const product = (id: string | null) => (id ? products.get(id) ?? null : null);
  const evaluated = (item: WizardItem) => preview?.items.find((row) => row.key === item.key) ?? null;
  const notReady = items.map((item) => ({ item, product: product(item.productId) })).filter((row) => row.product && !row.product.readiness.ready);
  const conflictCount = preview?.conflicts.length ?? 0;
  const canProceedFromClient = clientType === 'business' ? Boolean(organizationId) : Boolean(contactId);
  const initialStep = setup?.initialStep ?? 1;
  const visibleSteps = STEPS.filter((entry) => initialStep === 1 || entry.id >= 2);

  const updateItem = (key: string, change: (item: WizardItem) => WizardItem) =>
    setItems((current) => current.map((item) => (item.key === key ? change(item) : item)));
  const readinessWarning = (entry: WizardProduct) => `„${entry.name}” nie jest gotowy do oferty — ${entry.readiness.summary.toLowerCase()}.`;

  // ── Pozycje (jak `useOfferWizardItems` / `OfferWizardModel.add`) ─────────────────────────────────────────────────────

  /** Dodanie produktu (albo zmiana zakresu dodanego); `quantity` — ilość nowej pozycji (podpowiedź AI), `silent` — bez komunikatu. */
  const add = (entry: WizardProduct, variant: WizardVariant | null = null, pack: WizardPackage | null = null,
    options: { quantity?: number; silent?: boolean } = {}): boolean => {
    const existing = items.find((item) => item.productId === entry.id);
    if (entry.modular) {
      if (options.silent) return false;
      if (existing) {
        updateItem(existing.key, (item) => ({ ...item, draft: { ...item.draft, quantity: item.draft.quantity + 1 } }));
        notice.notify(`${entry.name}: ilość ${plain(existing.draft.quantity + 1)}`);
        return true;
      }
      setConfigTarget({ productId: entry.id, productName: entry.name, snapshot: null, quantity: Math.max(1, options.quantity ?? 1), lineKey: null, item: null });
      return false;
    }
    const selectedPackage = variant ? null : (pack ?? entry.packages[0] ?? null);
    const base = selectedPackage?.priceNet ?? variant?.priceNet ?? entry.basePrice;
    const addons = selectedPackage && !selectedPackage.includeProductAddons ? [] : entry.addons;
    const source = selectedPackage ? 'manual' : (variant?.quantitySource ?? entry.quantitySource);
    const name = selectedPackage ? `${entry.name} — ${selectedPackage.name}` : variant ? `${entry.name} — ${variant.name}` : entry.name;
    const description = selectedPackage ? [selectedPackage.included, selectedPackage.bonus].filter(Boolean).join('. ') : variant ? variant.description : entry.description;
    const showVariants = selectedPackage ? true : !entry.packagesEnabled;
    const scoped = Boolean(variant || selectedPackage);
    if (existing) {
      updateItem(existing.key, (item) => (scoped ? {
        ...item, name, description, unit: entry.unit,
        draft: {
          ...item.draft, variantId: selectedPackage ? null : variant?.id ?? null, packageId: selectedPackage?.id ?? '', unitPrice: base, addons,
          quantitySource: source, showVariants, showVariantPrices: !selectedPackage, packageOptions: undefined,
        },
      } : { ...item, draft: { ...item.draft, quantity: item.draft.quantity + 1 } }));
      if (!options.silent) notice.notify(scoped ? `Zakres pozycji: ${name}` : `${entry.name}: ilość ${plain(existing.draft.quantity + 1)}`);
    } else {
      const draft = {
        ...emptyDraft(Math.max(1, options.quantity ?? 1), 1, base), variantId: selectedPackage ? null : variant?.id ?? null, packageId: selectedPackage?.id ?? '', addons,
        quantitySource: source, showVariants, showVariantPrices: !selectedPackage,
      };
      setItems((current) => [...current, { key: newKey(), productId: entry.id, name, description, unit: entry.unit, draft }]);
      if (!options.silent) notice.notify(entry.readiness.ready ? `Dodano do oferty: ${name}` : readinessWarning(entry), !entry.readiness.ready);
    }
    warnConflicts.current = true;
    return true;
  };

  const saveConfiguration = (configuration: ShowcaseOfferConfiguration, target: ShowcaseConfiguratorTarget) => {
    const { snapshot, view } = configuration;
    const total = view.calculatorTotal ?? 0;
    const description = view.scope.join('\n');
    if (target.lineKey) {
      calculator.current[target.lineKey] = total;
      updateItem(target.lineKey, (item) => ({
        ...item, name: view.title || item.name, description,
        draft: { ...item.draft, modular: snapshot, unitPrice: item.draft.modularManual ? item.draft.unitPrice : total },
      }));
      notice.notify(`Zapisano konfigurację: ${view.title || target.productName}`);
    } else {
      const key = newKey();
      calculator.current[key] = total;
      const draft = { ...emptyDraft(1, 1, total), showVariants: false, showVariantPrices: false, modular: snapshot, modularManual: false };
      setItems((current) => [...current, { key, productId: target.productId, name: view.title || target.productName, description, unit: 'zestaw', draft }]);
      const entry = product(target.productId);
      notice.notify(entry && !entry.readiness.ready ? readinessWarning(entry) : `Dodano do oferty: ${view.title || target.productName}`, Boolean(entry && !entry.readiness.ready));
    }
    warnConflicts.current = true;
    setConfigTarget(null);
  };

  /** Zapis edycji (`saveEditedItem`): cena jednostkowa z dodatkami → cena bazowa bez dodatków. */
  const saveEdit = (key: string, input: { name: string; description: string; quantity: number; days: number; unitPrice: number }) => {
    const item = items.find((entry) => entry.key === key);
    if (!item) return;
    const current = evaluated(item);
    const extras = current ? current.unitPrice - current.baseUnitPrice : 0;
    const price = Number.isFinite(input.unitPrice) ? Math.max(0, input.unitPrice) : 0;
    updateItem(key, (entry) => {
      const draft = {
        ...entry.draft,
        quantity: Number.isFinite(input.quantity) ? Math.max(1, input.quantity) : 1,
        days: Math.max(1, Math.min(3650, Number.isFinite(input.days) ? Math.trunc(input.days) : 1)),
      };
      if (draft.modular) {
        // Zestaw: zmieniona cena staje się własną ceną bazową (kalkulator jej nie nadpisze).
        if (Math.abs(price - (current?.unitPrice ?? entry.draft.unitPrice)) > 0.004) {
          draft.modularManual = true;
          draft.unitPrice = price;
        }
      } else {
        draft.unitPrice = entry.productId == null ? price : price - extras;
      }
      return { ...entry, name: input.name.trim() || 'Pozycja oferty', description: input.description.trim(), draft };
    });
    setEditing(null);
  };

  const applyCalculatorPrice = (key: string) => {
    const total = calculator.current[key];
    updateItem(key, (item) => ({ ...item, draft: { ...item.draft, modularManual: false, unitPrice: total ?? item.draft.unitPrice } }));
    if (total == null) notice.notify('Cena z kalkulatora pojawi się po zapisaniu konfiguracji („Konfiguruj zestaw”).');
    setEditing(null);
  };

  const remove = (key: string) => {
    setItems((current) => current.filter((item) => item.key !== key));
    delete calculator.current[key];
  };

  const addCustom = (input: { name: string; description: string; quantity: number; days: number; price: number }) => {
    setItems((current) => [...current, {
      key: newKey(), productId: null, name: input.name.trim(), description: input.description.trim(), unit: 'szt',
      draft: emptyDraft(Math.max(1, input.quantity), Math.max(1, Math.trunc(input.days)), Math.max(0, input.price)),
    }]);
    setCustomOpen(false);
  };

  // ── Podpowiedzi AI ───────────────────────────────────────────────────────────────────────────────────────────────

  /** „Zaproponuj z AI” — trzy karty (w kolejności z ekranu) i opcjonalnie cel eventu; propozycja trafia do pól. */
  const proposeAssumptions = async () => {
    const base = assumptions ?? syncGuestCountAssumptions(normalizeEventAssumptionItems([]), guests);
    const { instructions, withGoal } = assumptionAI;
    const reply = await notice.run('AI przygotowuje założenia… (do 2 minut)', () => wizardAssumptionsAI(eventId, {
      items: base, goal: fields.goal, guestCount: guests, productNames: items.map((item) => item.name), instructions: instructions.trim(), generateGoal: withGoal,
    }));
    if (!reply) return;
    if (reply.items.length !== 3) {
      notice.notify('AI nie przygotowało trzech kompletnych założeń. Spróbuj ponownie.', true);
      return;
    }
    setAssumptions(syncGuestCountAssumptions(reply.items.map((item) => ({
      key: item.key as EventAssumptionKey, label: item.label, value: item.value, badge_value: item.badge_value,
    })), guests));
    if (withGoal && reply.goal) setFields((value) => ({ ...value, goal: reply.goal!.slice(0, EVENT_GOAL_MAX_LENGTH) }));
    setAiSources(reply.sources);
    setAssumptionAI((value) => ({ ...value, open: false }));
    notice.notify(withGoal ? 'AI uzupełniło założenia i cel eventu — sprawdź je przed utworzeniem oferty.' : 'AI uzupełniło założenia — sprawdź je przed utworzeniem oferty.');
  };

  /** „Dobierz z AI” — produkty z katalogu do tego eventu (bez zapisu; dodajesz sam). */
  const suggestProducts = async () => {
    const reply = await notice.run('AI dobiera produkty z katalogu… (do minuty)', () => wizardSuggest(eventId, {
      items: items.map((item) => ({ productId: item.productId, name: item.name, quantity: item.draft.quantity })),
      guestCount: guests, goal: fields.goal, notes: fields.notes, instructions: suggest.instructions.trim(),
    }));
    if (!reply) return;
    setSuggest((value) => ({ ...value, open: false, result: reply }));
    if (!reply.products.length) notice.notify('AI nie znalazło pasujących produktów w katalogu — doprecyzuj wskazówki.', true);
  };

  const addSuggestion = (suggestion: WizardSuggestion, silent = false) => {
    const entry = product(suggestion.productId);
    if (!entry) return false;
    const pack = suggestion.packageId ? entry.packages.find((option) => option.id === suggestion.packageId) ?? null : null;
    const variant = !pack && suggestion.variantId ? entry.variants.find((option) => option.id === suggestion.variantId) ?? null : null;
    return add(entry, variant, pack, { quantity: suggestion.quantity ?? 1, silent });
  };

  const addAllSuggestions = (list: WizardSuggestion[]) => {
    let added = 0;
    let modular = 0;
    for (const suggestion of list) {
      if (items.some((item) => item.productId === suggestion.productId)) continue;
      if (product(suggestion.productId)?.modular) {
        modular += 1;
        continue;
      }
      if (addSuggestion(suggestion, true)) added += 1;
    }
    notice.notify(added
      ? `Dodano ${added} ${added === 1 ? 'pozycję' : 'pozycji'} z podpowiedzi AI${modular ? ` — produkty ze sceną lub LED (${modular}) dodaj przez konfigurator` : ''}.`
      : modular ? 'Produkty ze sceną lub LED dodaj przez „Skonfiguruj i dodaj”.' : 'Wszystkie podpowiedzi są już w ofercie.');
  };

  // ── Utworzenie ─────────────────────────────────────────────────────────────────────────────────────────────────────

  const create = async (acceptShortage: boolean) => {
    if (creating) return;
    setCreating(true);
    const reply = await notice.run('Tworzę ofertę…', () => wizardCreate(eventId, {
      items, audience, targetNet, clientType, organizationId, contactId, acceptShortage, offer: fields,
    }).catch((cause) => {
      throw new Error(`Błąd podczas tworzenia oferty: ${cause instanceof Error ? cause.message : 'nieznany błąd'}`);
    }));
    setCreating(false);
    if (!reply) {
      setRetry((value) => value + 1);
      return;
    }
    // Karty założeń z kreatora (także z AI) — zapis przed PDF strony oferty; błąd nie cofa utworzonej oferty.
    if (assumptions) {
      const saved = await notice.run('Zapisuję założenia…', () => saveAssumptions(reply.id, assumptions, fields.goal.trim()));
      if (!saved) notice.notify('Oferta utworzona, ale założeń nie udało się zapisać — uzupełnij je na stronie oferty.', true);
    }
    onCreated(reply);
  };

  const start = () => {
    if (!items.length) {
      notice.notify('Dodaj przynajmniej jedną pozycję do oferty', true);
      return;
    }
    if (conflictCount > 0) {
      Alert.alert('Wykryto konflikty sprzętowe',
        `Brakuje ${conflictCount} pozycji sprzętu w terminie eventu.\n\nCzy chcesz utworzyć ofertę mimo to?\n\nEvent zostanie oznaczony jako mający braki sprzętowe.`,
        [{ text: 'Anuluj', style: 'cancel' }, { text: 'Utwórz mimo to', onPress: () => void create(true) }]);
      return;
    }
    void create(false);
  };

  // ── Widok ──────────────────────────────────────────────────────────────────────────────────────────────────────────

  if (!setup) {
    return (
      <View style={styles.center}>
        {loadError ? (
          <>
            <Feather name="alert-circle" size={28} color={colors.status.error} />
            <Text style={[styles.text, styles.centerText]}>{loadError}</Text>
            <SmallButton label="Spróbuj ponownie" icon="refresh-cw" primary onPress={() => void load()} />
            {onCancel ? <SmallButton label={cancelLabel} icon="x" onPress={onCancel} /> : null}
          </>
        ) : (
          <>
            <ActivityIndicator color={colors.primary.gold} size="large" />
            <Text style={styles.muted}>Uzupełniam dane z eventu…</Text>
          </>
        )}
      </View>
    );
  }

  const stepsBar = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.steps}>
      {visibleSteps.map((entry, index) => {
        const active = step >= entry.id;
        const reachable = entry.id <= step || canProceedFromClient;
        return (
          <React.Fragment key={entry.id}>
            {index > 0 ? <Feather name="chevron-right" size={16} color={colors.text.tertiary} /> : null}
            <TouchableOpacity onPress={() => setStep(entry.id)} disabled={!reachable || creating} style={styles.step} accessibilityRole="button"
              accessibilityState={{ selected: step === entry.id }}>
              <View style={[styles.stepNumber, active && styles.stepNumberActive]}>
                <Text style={[styles.stepNumberText, active && styles.stepNumberTextActive]}>{initialStep === 2 ? entry.id - 1 : entry.id}</Text>
              </View>
              {wide || step === entry.id ? <Text style={[styles.stepLabel, active && styles.text]}>{entry.label}</Text> : null}
            </TouchableOpacity>
          </React.Fragment>
        );
      })}
    </ScrollView>
  );

  const pricing = preview?.pricing;
  const footer = (
    <View style={styles.footer}>
      {step > initialStep ? (
        <SmallButton label="Wstecz" icon="chevron-left" disabled={creating} onPress={() => setStep((value) => Math.max(initialStep, value - 1))} />
      ) : onCancel ? <SmallButton label={cancelLabel} icon="x" disabled={creating} onPress={onCancel} /> : <View />}
      <View style={styles.footerSummary}>
        {previewing ? <ActivityIndicator size="small" color={colors.primary.gold} /> : null}
        <View style={styles.flexShrink}>
          <Text style={styles.footerTotal} numberOfLines={1}>{amount(pricing?.gross ?? 0)} zł brutto</Text>
          <Text style={styles.muted} numberOfLines={1}>{items.length} {items.length === 1 ? 'pozycja' : 'pozycji'} · {amount(pricing?.targetNet ?? 0)} zł netto</Text>
        </View>
      </View>
      {step < 4 ? (
        <TouchableOpacity onPress={() => setStep((value) => value + 1)} disabled={step === 1 && !canProceedFromClient}
          style={[kit.primary, step === 1 && !canProceedFromClient && kit.disabled]} accessibilityRole="button">
          <Text style={kit.primaryText}>Dalej</Text>
          <Feather name="chevron-right" size={18} color={colors.background.primary} />
        </TouchableOpacity>
      ) : (
        <TouchableOpacity onPress={start} disabled={creating || !items.length} style={[kit.primary, (creating || !items.length) && kit.disabled]} accessibilityRole="button">
          {creating ? <ActivityIndicator size="small" color={colors.background.primary} /> : <Feather name="check" size={18} color={colors.background.primary} />}
          <Text style={kit.primaryText}>{creating ? 'Tworzenie…' : 'Utwórz ofertę'}</Text>
        </TouchableOpacity>
      )}
    </View>
  );

  // Krok 1 — klient
  const clientStep = (
    <View style={styles.section}>
      <Text style={styles.title}>Wybierz typ klienta</Text>
      <View style={styles.typeRow}>
        {([
          ['business', 'Klient biznesowy', 'Organizacja / Firma', 'briefcase'],
          ['individual', 'Klient indywidualny', 'Osoba prywatna', 'users'],
        ] as const).map(([type, title, subtitle, icon]) => (
          <TouchableOpacity key={type} onPress={() => setClientType(type)} style={[styles.typeCard, clientType === type && styles.typeCardActive]}
            accessibilityRole="radio" accessibilityState={{ selected: clientType === type }}>
            <Feather name={icon} size={24} color={colors.primary.gold} />
            <Text style={styles.cardTitle}>{title}</Text>
            <Text style={styles.muted}>{subtitle}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {clientType === 'business' ? (
        <>
          <Text style={styles.title}>Wybierz organizację</Text>
          <SelectList searchable maxHeight={420} selected={organizationId ? [organizationId] : []} onToggle={setOrganizationId}
            emptyText="Brak organizacji."
            options={setup.organizations.map((org) => ({ id: org.id, label: org.name, detail: [org.nip ? `NIP: ${org.nip}` : '', org.email].filter(Boolean).join(' · ') }))} />
        </>
      ) : (
        <>
          <View style={kit.between}>
            <Text style={styles.title}>Wybierz kontakt</Text>
            <SmallButton label="Dodaj nowego klienta" icon="user-plus" onPress={() => setContactOpen(true)} />
          </View>
          <SelectList searchable maxHeight={420} selected={contactId ? [contactId] : []} onToggle={setContactId} emptyText="Brak kontaktów."
            options={contacts.map((contact) => ({ id: contact.id, label: contact.name, detail: [contact.email, contact.phone].filter(Boolean).join(' · ') }))} />
        </>
      )}
    </View>
  );

  const needsTables = preview?.needsTables ?? false;
  const tables = audience.tableCount ?? (audience.guestCount && audience.guestCount > 0
    ? Math.ceil(audience.guestCount / ((audience.guestsPerTable ?? 10) || 10)) : null);
  const audienceFields = (
    <View style={styles.box}>
      <View style={styles.fieldRow}>
        <View style={styles.field}>
          <Label>Liczba osób — opcjonalnie</Label>
          <NumberField value={audience.guestCount} placeholder="Nie ustalono" onChange={(guestCount) => setAudience((value) => ({ ...value, guestCount }))} />
        </View>
        {needsTables ? (
          <>
            <View style={styles.field}>
              <Label>Średnio osób przy okrągłym stole</Label>
              <NumberField value={audience.guestsPerTable} placeholder="10" onChange={(guestsPerTable) => setAudience((value) => ({ ...value, guestsPerTable }))} />
            </View>
            <View style={styles.field}>
              <Label>Liczba stołów — opcjonalnie</Label>
              <NumberField value={audience.tableCount} placeholder="Oblicz automatycznie" onChange={(tableCount) => setAudience((value) => ({ ...value, tableCount }))} />
            </View>
          </>
        ) : null}
      </View>
      <Text style={styles.muted}>Liczba osób jest wymagana przy pozycjach rozliczanych na osobę lub stół i pakietach korzystających z kalkulatora. Zmiana przelicza powiązane pozycje, zachowując rabaty.</Text>
      {needsTables ? (
        <Text style={styles.muted}>{tables != null ? `Do wyceny: ${plain(tables)} stołów. ` : ''}Liczbę stołów zaokrąglamy w górę. Możesz wpisać rzeczywistą liczbę zamiast wyliczonej.</Text>
      ) : null}
    </View>
  );

  // Założenia (trzy karty do PDF) i cel eventu — z „Zaproponuj z AI”
  const assumptionsSection = (
    <View style={styles.box}>
      <View style={styles.headRow}>
        <View style={styles.flex}>
          <Text style={styles.cardTitle}>Założenia i cel eventu</Text>
          <Text style={styles.muted}>Trzy najważniejsze informacje o realizacji — karty i liczbowe znaczniki trafią na stronę założeń w PDF.</Text>
        </View>
        <SmallButton label="Zaproponuj z AI" icon="zap" primary={!assumptionAI.open} onPress={() => setAssumptionAI((value) => ({ ...value, open: !value.open }))} />
      </View>
      {assumptionAI.open ? (
        <View style={styles.aiBox}>
          <Text style={styles.muted}>
            AI uzupełni trzy karty w tej samej kolejności — z danych eventu (nazwa, termin, miejsce, kategoria, opis, budżet), powiązanego zapytania
            (ustalenia, analizy, korespondencja), pozycji szkicu i Twoich wskazówek. Brakujące fakty oznaczy do doprecyzowania.
          </Text>
          <View style={styles.switchRow}>
            <Text style={[styles.text, styles.flex]}>Uzupełnij również cel eventu</Text>
            <Switch value={assumptionAI.withGoal} onValueChange={(withGoal) => setAssumptionAI((value) => ({ ...value, withGoal }))}
              trackColor={{ false: shade(0.4), true: colors.primary.gold }} thumbColor={colors.white} />
          </View>
          <Label>Co chcesz osiągnąć? (opcjonalnie)</Label>
          <TextInput value={assumptionAI.instructions} style={[kit.input, kit.multiline]} multiline textAlignVertical="top" placeholderTextColor={colors.text.tertiary}
            onChangeText={(instructions) => setAssumptionAI((value) => ({ ...value, instructions: instructions.slice(0, EVENT_ASSUMPTION_AI_INSTRUCTIONS_MAX_LENGTH) }))}
            placeholder="Np. gala firmowa: podkreśl efekt wow przy wejściu gości i bezpieczeństwo realizacji. Ton profesjonalny, bez sloganów." />
          <View style={kit.row}>
            <SmallButton label="Przygotuj propozycję" icon="zap" primary disabled={Boolean(notice.busy)} onPress={() => void proposeAssumptions()} />
            <SmallButton label="Anuluj" icon="x" onPress={() => setAssumptionAI((value) => ({ ...value, open: false }))} />
          </View>
        </View>
      ) : null}
      {aiSources ? <Text style={styles.hint}>{aiSources}</Text> : null}
      {assumptions ? (
        <>
          <AssumptionCards items={assumptions} guestCount={guests} wide={wide} onChange={setAssumptions} />
          <TouchableOpacity onPress={() => { setAssumptions(null); setAiSources(null); }} accessibilityRole="button">
            <Text style={styles.link}>{setup.hasDescription ? 'Wyczyść karty — użyj opisu eventu' : 'Wyczyść karty'}</Text>
          </TouchableOpacity>
        </>
      ) : (
        <>
          <Text style={styles.muted}>{setup.hasDescription
            ? 'Bez kart oferta weźmie opis eventu do karty „Przebieg i potrzeby klienta”. Uzupełnij karty sam albo poproś AI o propozycję.'
            : 'Karty są puste — uzupełnij je sam albo poproś AI o propozycję. Zmienisz je też później na stronie oferty.'}</Text>
          <View style={kit.row}>
            <SmallButton label="Uzupełnij karty" icon="edit-2" onPress={() => setAssumptions(syncGuestCountAssumptions(normalizeEventAssumptionItems([]), guests))} />
          </View>
        </>
      )}
      <Label>Cel eventu</Label>
      <TextInput value={fields.goal} onChangeText={(goal) => setFields((value) => ({ ...value, goal: goal.slice(0, EVENT_GOAL_MAX_LENGTH) }))}
        style={[kit.input, kit.multiline]} multiline placeholder="Co klient chce osiągnąć dzięki eventowi?" placeholderTextColor={colors.text.tertiary}
        textAlignVertical="top" />
    </View>
  );

  // Krok 2 — dane podstawowe
  const basicsStep = (
    <View style={styles.section}>
      <View style={styles.box}>
        <Text style={styles.cardTitle}>{setup.event.name}</Text>
        {setup.event.startsAt ? (
          <Text style={styles.muted}>Termin eventu: {dayTime(setup.event.startsAt)}{setup.event.endsAt ? ` – ${dayTime(setup.event.endsAt)}` : ''}</Text>
        ) : null}
        <Text style={styles.muted}>Dostępne dane zostały uzupełnione z eventu. Możesz je dostosować do tej oferty.</Text>
      </View>
      <View style={styles.info}>
        <Feather name="info" size={16} color={tone('#60a5fa')} />
        <Text style={[styles.infoText, styles.flex]}>Numer oferty zostanie wygenerowany automatycznie w formacie OF/RRRR/MM/NNN (np. OF/2025/11/001)</Text>
      </View>
      <Label>Numer oferty (opcjonalnie)</Label>
      <TextInput value={fields.offerNumber} onChangeText={(offerNumber) => setFields((value) => ({ ...value, offerNumber }))} style={kit.input}
        placeholder="Zostaw puste dla automatycznego numeru" placeholderTextColor={colors.text.tertiary} autoCapitalize="characters" />
      {audienceFields}
      <Label>Miejsce eventu</Label>
      <TextInput value={fields.location} onChangeText={(location) => setFields((value) => ({ ...value, location }))} style={kit.input}
        placeholder="Wpisz miejsce eventu" placeholderTextColor={colors.text.tertiary} />
      <Label>Ważna do</Label>
      {fields.validUntil ? (
        <View style={kit.row}>
          <View style={styles.flex}><DayField value={fields.validUntil} onChange={(validUntil) => setFields((value) => ({ ...value, validUntil }))} /></View>
          <SmallButton label="Wyczyść" icon="x" onPress={() => setFields((value) => ({ ...value, validUntil: '' }))} />
        </View>
      ) : (
        <View style={kit.row}>
          <SmallButton label="Ustaw datę ważności" icon="calendar"
            onPress={() => setFields((value) => ({ ...value, validUntil: warsawDay(new Date(Date.now() + 14 * 86_400_000)) }))} />
        </View>
      )}
      {assumptionsSection}
      <Label>Notatki</Label>
      <TextInput value={fields.notes} onChangeText={(notes) => setFields((value) => ({ ...value, notes }))} style={[kit.input, kit.multiline]} multiline
        placeholder="Dodatkowe informacje o ofercie..." placeholderTextColor={colors.text.tertiary} textAlignVertical="top" />
    </View>
  );

  const conflictsCard = preview && (preview.conflicts.length || !preview.conflictsChecked) ? (
    <View style={[styles.box, styles.warnBox]}>
      {preview.conflicts.length ? (
        <>
          <View style={kit.row}>
            <Feather name="alert-triangle" size={16} color={tone('#fbbf24')} />
            <Text style={styles.cardTitle}>Braki sprzętu w terminie ({preview.conflicts.length})</Text>
            {previewing ? <Text style={styles.muted}>Sprawdzam...</Text> : null}
          </View>
          {preview.conflicts.map((row) => (
            <Text key={row.key} style={styles.text}>
              {row.name}<Text style={styles.muted}> — brakuje </Text>{plain(row.shortage)}
              <Text style={styles.muted}> (potrzeba {plain(row.required)}, dostępne {plain(row.available)})</Text>
            </Text>
          ))}
          <Text style={styles.muted}>Zamiennik albo akceptację braku wybierzesz przy rezerwacji sprzętu („Zarezerwuj sprzęt” na stronie oferty).</Text>
        </>
      ) : (
        <>
          <Text style={styles.warnText}>Nie udało się sprawdzić dostępności sprzętu w terminie eventu.</Text>
          <View style={kit.row}><SmallButton label="Przelicz ponownie" icon="refresh-cw" onPress={() => setRetry((value) => value + 1)} /></View>
        </>
      )}
    </View>
  ) : null;

  const previewErrorCard = previewError ? (
    <View style={[styles.box, styles.errorBox]}>
      <Text style={styles.text}>{previewError}</Text>
      <View style={kit.row}><SmallButton label="Przelicz ponownie" icon="refresh-cw" onPress={() => setRetry((value) => value + 1)} /></View>
    </View>
  ) : null;

  const readinessCard = notReady.length ? (
    <View style={[styles.box, styles.warnBox]}>
      <View style={kit.row}>
        <Feather name="alert-triangle" size={16} color={tone('#fbbf24')} />
        <Text style={styles.cardTitle}>Produkty niegotowe do oferty ({notReady.length})</Text>
      </View>
      <Text style={styles.muted}>Brakujące dane mogą dać niepełny PDF, zaniżone koszty i marżę albo umowę bez klauzul. Ofertę możesz utworzyć, ale przed wysłaniem uzupełnij produkty w katalogu.</Text>
      {notReady.map((row) => <Text key={row.item.key} style={styles.warnText}>{row.product?.name} — {row.product?.readiness.summary}</Text>)}
    </View>
  ) : null;

  // Podpowiedzi AI w katalogu
  const suggestion = suggest.result;
  const suggestionsCard = (
    <View style={[styles.box, styles.aiCard]}>
      <View style={styles.headRow}>
        <Feather name="zap" size={18} color={colors.primary.gold} />
        <View style={styles.flex}>
          <Text style={styles.cardTitle}>Podpowiedzi AI</Text>
          <Text style={styles.muted}>Produkty z katalogu dobrane do tego eventu — z pakietem lub wariantem, ilością i uzasadnieniem.</Text>
        </View>
        {!suggest.open ? (
          <SmallButton label={suggestion ? 'Dobierz ponownie' : 'Dobierz z AI'} icon="zap" primary={!suggestion}
            onPress={() => setSuggest((value) => ({ ...value, open: true }))} />
        ) : null}
      </View>
      {suggest.open ? (
        <View style={styles.gapSm}>
          <Label>Na co zwrócić uwagę? (opcjonalnie)</Label>
          <TextInput value={suggest.instructions} onChangeText={(instructions) => setSuggest((value) => ({ ...value, instructions: instructions.slice(0, 2000) }))}
            style={[kit.input, kit.multiline]} multiline textAlignVertical="top" placeholderTextColor={colors.text.tertiary}
            placeholder="Np. budżet do 20 tys. netto, sala bez podwieszeń, ważny pierwszy taniec i oprawa świetlna parkietu." />
          <View style={kit.row}>
            <SmallButton label="Dobierz produkty" icon="zap" primary disabled={Boolean(notice.busy)} onPress={() => void suggestProducts()} />
            <SmallButton label="Anuluj" icon="x" onPress={() => setSuggest((value) => ({ ...value, open: false }))} />
          </View>
        </View>
      ) : null}
      {suggestion ? (
        <View style={styles.gapSm}>
          {suggestion.summary ? <Text style={styles.text}>{suggestion.summary}</Text> : null}
          {suggestion.products.map((entry) => {
            const catalogEntry = product(entry.productId);
            const inOffer = items.some((item) => item.productId === entry.productId);
            return (
              <View key={entry.productId} style={styles.suggestion}>
                <View style={styles.flex}>
                  <Text style={styles.cardTitle}>{entry.name}{entry.scope ? <Text style={styles.accent}> — {entry.scope}</Text> : null}</Text>
                  <Text style={styles.muted}>{entry.quantity == null ? 'Ilość z liczby osób / stołów' : `Ilość: ${plain(entry.quantity)}`}{catalogEntry?.modular ? ' · rozmiar w konfiguratorze' : ''}</Text>
                  {entry.reason ? <Text style={styles.text}>{entry.reason}</Text> : null}
                  {catalogEntry && !catalogEntry.readiness.ready ? <Text style={styles.warnText}>⚠ Niegotowy do oferty — {catalogEntry.readiness.summary.toLowerCase()}</Text> : null}
                </View>
                {inOffer ? (
                  <View style={styles.badge}><Feather name="check" size={13} color={colors.background.primary} /><Text style={styles.badgeText}>W ofercie</Text></View>
                ) : (
                  <SmallButton label={catalogEntry?.modular ? 'Skonfiguruj' : 'Dodaj'} icon="plus" primary onPress={() => { addSuggestion(entry); }} />
                )}
              </View>
            );
          })}
          <View style={kit.row}>
            {suggestion.products.some((entry) => !items.some((item) => item.productId === entry.productId)) ? (
              <SmallButton label="Dodaj wszystkie" icon="check-square" primary onPress={() => addAllSuggestions(suggestion.products)} />
            ) : null}
            <SmallButton label="Ukryj" icon="eye-off" onPress={() => setSuggest((value) => ({ ...value, result: null }))} />
          </View>
          {suggestion.questions.length ? (
            <View style={styles.gapXs}>
              <Text style={styles.label}>Zapytaj klienta</Text>
              {suggestion.questions.map((question) => <Text key={question} style={styles.text}>• {question}</Text>)}
            </View>
          ) : null}
          {suggestion.tips.length ? (
            <View style={styles.gapXs}>
              <Text style={styles.label}>Wskazówki</Text>
              {suggestion.tips.map((tip) => <Text key={tip} style={styles.muted}>• {tip}</Text>)}
            </View>
          ) : null}
          <Text style={styles.hint}>Propozycje AI do sprawdzenia — ceny i dostępność liczy wycena oferty.{suggestion.inquiry ? ' Uwzględniono analizę powiązanego zapytania.' : ''}</Text>
        </View>
      ) : null}
    </View>
  );

  // Krok 3 — katalog
  const query = search.trim().toLowerCase();
  const filtered = (setup.products || []).filter((entry) => (category === 'all' || entry.categoryIds.includes(category))
    && (!query || entry.name.toLowerCase().includes(query) || entry.description.toLowerCase().includes(query)));
  const usedCategories = new Set((setup.products || []).flatMap((entry) => entry.categoryIds));
  const categories = setup.categories.filter((entry) => usedCategories.has(entry.id));

  const modeOf = (entry: WizardProduct): 'packages' | 'elements' => (entry.packages.length ? modes[entry.id] ?? 'packages' : 'elements');
  const choicesOf = (entry: WizardProduct): Choice[] => (modeOf(entry) === 'packages'
    ? entry.packages.map((pack) => ({ id: pack.id, name: pack.name, priceNet: pack.priceNet, scope: pack.included, bonus: pack.bonus, quoteOnly: quoteOnly(pack), variant: null, pack }))
    : entry.variants.map((variant) => ({ id: variant.id, name: variant.name, priceNet: variant.priceNet, scope: '', bonus: '', quoteOnly: false, variant, pack: null })));
  const priceLabel = (entry: WizardProduct) => {
    const list = choicesOf(entry);
    if (!list.length) return `${amount(entry.basePrice)} zł netto`;
    const lowest = list.reduce((min, choice) => (choice.priceNet < min.priceNet ? choice : min), list[0]);
    return lowest.quoteOnly ? 'Wycena indywidualna' : `od ${amount(lowest.priceNet)} zł netto`;
  };

  const renderProduct = ({ item: entry }: { item: WizardProduct }) => {
    const list = choicesOf(entry);
    const packageMode = modeOf(entry) === 'packages';
    const inOffer = items.find((item) => item.productId === entry.id) ?? null;
    const image = entry.imageUrl && /^https?:/i.test(entry.imageUrl) ? entry.imageUrl : null;
    const selected = (choice: Choice) => Boolean(inOffer) && (choice.pack ? inOffer?.draft.packageId === choice.pack.id : inOffer?.draft.variantId === choice.variant?.id);
    return (
      <View style={[styles.productCard, inOffer && styles.productCardActive]}>
        <View style={styles.productHead}>
          {image ? <Image source={{ uri: image }} style={styles.thumb} resizeMode="cover" /> : (
            <View style={[styles.thumb, styles.thumbEmpty]}><Feather name="package" size={22} color={colors.text.tertiary} /></View>
          )}
          <View style={styles.flex}>
            <Text style={styles.cardTitle}>{entry.name}</Text>
            {entry.category ? <Text style={styles.accentSmall}>{entry.category}</Text> : null}
            <Text style={styles.price}>{priceLabel(entry)}</Text>
          </View>
          {inOffer ? (
            <View style={styles.badge}>
              <Feather name="check" size={13} color={colors.background.primary} />
              <Text style={styles.badgeText}>W ofercie{inOffer.draft.quantity !== 1 ? ` ×${plain(inOffer.draft.quantity)}` : ''}</Text>
            </View>
          ) : null}
        </View>
        {entry.description ? <Text style={styles.muted} numberOfLines={2}>{entry.description}</Text> : null}
        {!entry.readiness.ready ? <Text style={styles.warnText}>⚠ Niegotowy do oferty — {entry.readiness.summary.toLowerCase()}</Text> : null}
        {entry.modular ? (
          <View style={styles.gapSm}>
            <View style={kit.row}>
              <SmallButton label={inOffer ? 'Dodaj kolejny zestaw' : 'Skonfiguruj i dodaj'} icon={inOffer ? 'plus' : 'sliders'} primary onPress={() => add(entry)} />
            </View>
            <Text style={styles.muted}>Produkt z konfiguratorem (scena, LED) — rozmiar i wyposażenie ustawisz w konfiguratorze.</Text>
          </View>
        ) : (
          <View style={styles.gapSm}>
            {entry.packages.length ? (
              entry.variants.length ? (
                <Segmented value={modeOf(entry)} onChange={(mode) => setModes((value) => ({ ...value, [entry.id]: mode }))}
                  options={[{ id: 'packages', label: 'Pakiety' }, { id: 'elements', label: 'Elementy' }]} />
              ) : null
            ) : null}
            {list.length ? (
              <View style={packageMode ? styles.gapSm : kit.wrap}>
                {list.map((choice) => {
                  const active = selected(choice);
                  return (
                    <TouchableOpacity key={choice.id} onPress={() => add(entry, choice.variant, choice.pack)}
                      style={[styles.choice, packageMode && styles.choiceWide, active && styles.choiceActive]} accessibilityRole="button"
                      accessibilityLabel={`Dodaj do oferty: ${entry.name} — ${choice.name}`} accessibilityState={{ selected: active }}>
                      <View style={styles.choiceHead}>
                        <Text style={[styles.choiceName, active && styles.accent]} numberOfLines={2}>{choice.name}</Text>
                        <Text style={styles.price}>{choice.quoteOnly ? 'Wycena indywidualna' : `${amount(choice.priceNet)} zł netto`}</Text>
                      </View>
                      {choice.scope ? <Text style={styles.muted} numberOfLines={3}>{choice.scope}</Text> : null}
                      {choice.bonus ? <Text style={styles.accentSmall} numberOfLines={2}>{choice.bonus}</Text> : null}
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : (
              <View style={kit.row}><SmallButton label={inOffer ? 'Dodaj jeszcze jedną' : 'Dodaj do oferty'} icon="plus" primary onPress={() => add(entry)} /></View>
            )}
            {entry.packages.length ? (
              <Text style={styles.hint}>{packageMode ? 'Pełne ceny pakietów. Dotknij pakietu, aby dodać go do oferty.'
                : 'Ceny elementów. Skonfigurowane dodatki, np. logistykę, zobaczysz po dodaniu.'}</Text>
            ) : null}
          </View>
        )}
      </View>
    );
  };

  const catalogHeader = (
    <View style={styles.section}>
      <View style={kit.between}>
        <Text style={styles.title}>Wybierz produkty z katalogu</Text>
        <Text style={styles.muted}>{items.length} {items.length === 1 ? 'pozycja' : 'pozycji'} w ofercie</Text>
      </View>
      {setup.priceNotice ? <Text style={styles.hint}>{setup.priceNotice}</Text> : null}
      {suggestionsCard}
      <View style={styles.search}>
        <Feather name="search" size={18} color={colors.text.tertiary} />
        <TextInput value={search} onChangeText={setSearch} style={styles.searchInput} placeholder="Szukaj produktu do dodania..."
          placeholderTextColor={colors.text.tertiary} autoCorrect={false} returnKeyType="search" />
        {search ? <TouchableOpacity onPress={() => setSearch('')} hitSlop={10}><Feather name="x" size={18} color={colors.text.tertiary} /></TouchableOpacity> : null}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
        <Chip label="Wszystkie kategorie" active={category === 'all'} onPress={() => setCategory('all')} />
        {categories.map((entry) => <Chip key={entry.id} label={entry.name} active={category === entry.id} onPress={() => setCategory(entry.id)} />)}
      </ScrollView>
      {preview?.needsTables || items.some((item) => evaluated(item)?.audienceRequired) ? audienceFields : null}
      {conflictsCard}
      {readinessCard}
    </View>
  );

  // Krok 4 — pozycje i podsumowanie
  const itemCard = (item: WizardItem) => {
    const row = evaluated(item);
    const entry = product(item.productId);
    const manual = item.draft.quantitySource === 'manual';
    return (
      <View key={item.key} style={styles.itemCard}>
        <View style={styles.itemHead}>
          <View style={styles.flex}>
            <Text style={styles.cardTitle}>{item.name}</Text>
            {item.description ? <Text style={styles.muted} numberOfLines={3}>{item.description}</Text> : null}
          </View>
          <TouchableOpacity onPress={() => remove(item.key)} style={styles.iconButton} accessibilityRole="button" accessibilityLabel={`Usuń pozycję: ${item.name}`}>
            <Feather name="trash-2" size={20} color={colors.status.error} />
          </TouchableOpacity>
        </View>
        <Text style={styles.text}>
          Ilość: {plain(row?.quantity ?? item.draft.quantity)} {row?.unit || item.unit} × {plain(row?.days ?? item.draft.days)} dni × {amount(row?.unitPrice ?? item.draft.unitPrice)} zł netto
        </Text>
        <Text style={styles.net}>Netto: {row ? `${amount(row.subtotal)} zł` : '—'}</Text>
        {row?.error ? <Text style={styles.errorText}>{row.error}</Text> : null}
        {row?.audienceRequired ? <Text style={styles.warnText}>Uzupełnij liczbę osób w danych podstawowych.</Text> : null}
        {entry && !entry.readiness.ready ? <Text style={styles.warnText}>⚠ Niegotowy do oferty — {entry.readiness.summary.toLowerCase()}</Text> : null}
        <View style={styles.itemActions}>
          {manual ? (
            <View style={kit.stepperRow}>
              <TouchableOpacity onPress={() => updateItem(item.key, (current) => ({ ...current, draft: { ...current.draft, quantity: Math.max(1, current.draft.quantity - 1) } }))}
                disabled={item.draft.quantity <= 1} style={[kit.stepperButton, item.draft.quantity <= 1 && kit.disabled]} accessibilityLabel="Zmniejsz ilość">
                <Feather name="minus" size={18} color={colors.primary.gold} />
              </TouchableOpacity>
              <Text style={styles.qty}>{plain(item.draft.quantity)}</Text>
              <TouchableOpacity onPress={() => updateItem(item.key, (current) => ({ ...current, draft: { ...current.draft, quantity: current.draft.quantity + 1 } }))}
                style={kit.stepperButton} accessibilityLabel="Zwiększ ilość">
                <Feather name="plus" size={18} color={colors.primary.gold} />
              </TouchableOpacity>
            </View>
          ) : <Text style={styles.muted}>{item.draft.quantitySource === 'tables' ? 'Ilość z liczby stołów' : 'Ilość z liczby osób'}</Text>}
          <View style={styles.flex} />
          {item.draft.modular && item.productId ? (
            <SmallButton label="Konfiguruj zestaw" icon="sliders" onPress={() => setConfigTarget({
              productId: item.productId as string, productName: entry?.name || item.name, snapshot: item.draft.modular as Record<string, unknown>,
              quantity: item.draft.quantity, lineKey: item.key, item: null,
            })} />
          ) : null}
          <SmallButton label="Edytuj" icon="edit-2" onPress={() => setEditing(item.key)} />
        </View>
      </View>
    );
  };

  const listNet = pricing?.listNet ?? 0;
  const setDiscountAmount = (value: number | null) =>
    setTargetNet(value == null ? null : Math.round((listNet - Math.min(listNet, Math.max(0, value))) * 100) / 100);
  const setDiscountPercent = (value: number | null) =>
    setTargetNet(value == null ? null : Math.round(listNet * (1 - Math.min(100, Math.max(0, value)) / 100) * 100) / 100);
  const totalsCard = (
    <View style={[styles.box, styles.totals, wide && styles.totalsWide]}>
      <View style={[styles.gapSm, wide && styles.flex]}>
        <View style={kit.between}><Text style={styles.muted}>Wartość pozycji netto</Text><Text style={styles.text}>{amount(listNet)} zł</Text></View>
        {pricing && pricing.discountAmount > 0 ? (
          <View style={kit.between}>
            <Text style={styles.success}>Rabat {amount(pricing.discountPercent)}%</Text>
            <Text style={styles.success}>− {amount(pricing.discountAmount)} zł</Text>
          </View>
        ) : null}
        <View style={styles.divider} />
        <View style={kit.between}><Text style={styles.cardTitle}>Po rabacie netto</Text><Text style={styles.big}>{amount(pricing?.targetNet ?? 0)} zł</Text></View>
        <View style={kit.between}><Text style={styles.muted}>VAT {plain(pricing?.taxPercent ?? setup.taxPercent)}%</Text><Text style={styles.muted}>{amount(pricing?.taxAmount ?? 0)} zł</Text></View>
        <View style={kit.between}><Text style={styles.cardTitle}>Wartość brutto</Text><Text style={styles.cardTitle}>{amount(pricing?.gross ?? 0)} zł</Text></View>
      </View>
      <View style={[styles.gapSm, wide && styles.targetColumn]}>
        <Label>Docelowa cena oferty netto</Label>
        <NumberField value={targetNet} onChange={setTargetNet} placeholder={amount(listNet)} suffix="zł" />
        <View style={styles.fieldRow}>
          <View style={styles.field}>
            <Label>Rabat netto</Label>
            <NumberField value={pricing && pricing.discountAmount > 0 ? Math.round(pricing.discountAmount * 100) / 100 : null} onChange={setDiscountAmount} placeholder="0,00" suffix="zł" />
          </View>
          <View style={styles.field}>
            <Label>Rabat procentowy</Label>
            <NumberField value={pricing && pricing.discountPercent > 0 ? Math.round(pricing.discountPercent * 100) / 100 : null} onChange={setDiscountPercent} placeholder="0,00" suffix="%" />
          </View>
        </View>
        <Text style={styles.muted}>Możesz wpisać cenę końcową, kwotę rabatu albo procent. Pozostałe wartości przeliczą się automatycznie.</Text>
      </View>
    </View>
  );

  const itemsStep = (
    <View style={styles.section}>
      <View style={kit.between}>
        <Text style={styles.title}>Pozycje oferty</Text>
        <SmallButton label="Dodaj pozycję" icon="plus" primary onPress={() => setCustomOpen(true)} />
      </View>
      {items.length ? items.map(itemCard) : (
        <View style={styles.empty}>
          <Feather name="shopping-cart" size={28} color={colors.text.tertiary} />
          <Text style={styles.muted}>Brak pozycji w ofercie. Dodaj pierwszą pozycję albo wybierz produkty z katalogu.</Text>
          <SmallButton label="Katalog produktów" icon="grid" onPress={() => setStep(3)} />
        </View>
      )}
      {previewErrorCard}
      {readinessCard}
      {conflictsCard}
      {totalsCard}
    </View>
  );

  const editItem = editing ? items.find((item) => item.key === editing) ?? null : null;

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}>
      {stepsBar}
      {step === 3 ? (
        <FlatList data={filtered} keyExtractor={(entry) => entry.id} renderItem={renderProduct} extraData={[items, modes]}
          ListHeaderComponent={catalogHeader} contentContainerStyle={[styles.content, wide && styles.contentWide]} keyboardShouldPersistTaps="handled"
          ItemSeparatorComponent={() => <View style={styles.separator} />} initialNumToRender={12} windowSize={9}
          ListEmptyComponent={<Text style={[styles.muted, styles.centerText]}>{query || category !== 'all' ? 'Brak produktów dla tych filtrów.' : 'Katalog jest pusty.'}</Text>} />
      ) : (
        <ScrollView contentContainerStyle={[styles.content, wide && styles.contentWide]} keyboardShouldPersistTaps="handled">
          {step === 1 ? clientStep : step === 2 ? basicsStep : itemsStep}
          {step !== 4 ? previewErrorCard : null}
        </ScrollView>
      )}
      {footer}

      <NoticeScope value={notice.scope}>
        <ContactSheet visible={contactOpen} notice={notice} onClose={() => setContactOpen(false)} onAdded={(contact) => {
          setContacts((current) => [...current, contact]);
          setContactId(contact.id);
          setContactOpen(false);
          notice.notify('Klient został dodany pomyślnie');
        }} />
        <CustomItemSheet visible={customOpen} taxPercent={setup.taxPercent} onClose={() => setCustomOpen(false)} onAdd={addCustom} />
        <ItemEditSheet item={editItem} evaluatedPrice={editItem ? evaluated(editItem)?.unitPrice ?? null : null} taxPercent={setup.taxPercent}
          onClose={() => setEditing(null)} onSave={saveEdit} onCalculatorPrice={applyCalculatorPrice} />
      </NoticeScope>
      <ShowcaseConfigurator target={configTarget} accent={colors.primary.gold} surface={colors.background.primary} configure={configureModular}
        onClose={() => setConfigTarget(null)} onSave={saveConfiguration} />
    </KeyboardAvoidingView>
  );
}

// ── Okna ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** „Dodaj nowego klienta” (osoba prywatna). */
function ContactSheet({ visible, notice, onClose, onAdded }: {
  visible: boolean; notice: Notice; onClose: () => void; onAdded: (contact: WizardSetup['contacts'][number]) => void;
}) {
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', phone: '' });
  useEffect(() => { if (visible) setForm({ firstName: '', lastName: '', email: '', phone: '' }); }, [visible]);
  const valid = Boolean(form.firstName.trim() && form.lastName.trim());
  const save = async () => {
    const contact = await notice.run('Dodaję klienta…', () => wizardContact({
      firstName: form.firstName.trim(), lastName: form.lastName.trim(), email: form.email.trim(), phone: form.phone.trim(),
    }));
    if (contact) onAdded(contact);
  };
  const input = (key: keyof typeof form, label: string, extra: Partial<React.ComponentProps<typeof TextInput>> = {}) => (
    <>
      <Label>{label}</Label>
      <TextInput value={form[key]} onChangeText={(value) => setForm((current) => ({ ...current, [key]: value }))} style={kit.input}
        placeholderTextColor={colors.text.tertiary} {...extra} />
    </>
  );
  return (
    <Sheet visible={visible} title="Dodaj nowego klienta" onClose={onClose} width={480}
      footer={<SheetActions onCancel={onClose} onConfirm={() => void save()} label="Dodaj" disabled={!valid || Boolean(notice.busy)} saving={Boolean(notice.busy)} />}>
      {input('firstName', 'Imię *', { autoCapitalize: 'words' })}
      {input('lastName', 'Nazwisko *', { autoCapitalize: 'words' })}
      {input('email', 'Email', { keyboardType: 'email-address', autoCapitalize: 'none', autoCorrect: false })}
      {input('phone', 'Telefon', { keyboardType: 'phone-pad' })}
    </Sheet>
  );
}

function Amounts({ net, taxPercent }: { net: number; taxPercent: number }) {
  const vat = Math.round(net * taxPercent) / 100;
  return (
    <View style={styles.amounts}>
      <Text style={styles.muted}>Netto: {amount(net)} zł</Text>
      <Text style={styles.muted}>VAT: {amount(vat)} zł</Text>
      <Text style={styles.accentStrong}>Brutto: {amount(net + vat)} zł</Text>
    </View>
  );
}

/** „Dodaj pozycję” — pozycja własna (bez produktu z katalogu). */
function CustomItemSheet({ visible, taxPercent, onClose, onAdd }: {
  visible: boolean; taxPercent: number; onClose: () => void;
  onAdd: (input: { name: string; description: string; quantity: number; days: number; price: number }) => void;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [quantity, setQuantity] = useState<number | null>(1);
  const [days, setDays] = useState<number | null>(1);
  const [price, setPrice] = useState<number | null>(0);
  useEffect(() => {
    if (!visible) return;
    setName(''); setDescription(''); setQuantity(1); setDays(1); setPrice(0);
  }, [visible]);
  const net = (quantity ?? 0) * (days ?? 0) * (price ?? 0);
  return (
    <Sheet visible={visible} title="Nowa pozycja" onClose={onClose} width={560}
      footer={<SheetActions onCancel={onClose} label="Dodaj" disabled={!name.trim()}
        onConfirm={() => onAdd({ name, description, quantity: quantity ?? 1, days: days ?? 1, price: price ?? 0 })} />}>
      <Label>Nazwa</Label>
      <TextInput value={name} onChangeText={setName} style={kit.input} placeholder="Nazwa" placeholderTextColor={colors.text.tertiary} />
      <Label>Opis</Label>
      <TextInput value={description} onChangeText={setDescription} style={[kit.input, kit.multiline]} multiline placeholder="Opis"
        placeholderTextColor={colors.text.tertiary} textAlignVertical="top" />
      <View style={styles.fieldRow}>
        <View style={styles.field}><Label>Ilość</Label><NumberField value={quantity} onChange={setQuantity} /></View>
        <View style={styles.field}><Label>Dni</Label><NumberField value={days} onChange={setDays} /></View>
        <View style={styles.field}><Label>Cena netto</Label><NumberField value={price} onChange={setPrice} suffix="zł" /></View>
      </View>
      <Amounts net={net} taxPercent={taxPercent} />
    </Sheet>
  );
}

/** Edycja pozycji w podsumowaniu: nazwa, opis, ilość, dni, cena jednostkowa (z dodatkami, jak na Macu). */
function ItemEditSheet({ item, evaluatedPrice, taxPercent, onClose, onSave, onCalculatorPrice }: {
  item: WizardItem | null; evaluatedPrice: number | null; taxPercent: number; onClose: () => void;
  onSave: (key: string, input: { name: string; description: string; quantity: number; days: number; unitPrice: number }) => void;
  onCalculatorPrice: (key: string) => void;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [quantity, setQuantity] = useState<number | null>(1);
  const [days, setDays] = useState<number | null>(1);
  const [price, setPrice] = useState<number | null>(0);
  const key = item?.key ?? null;
  useEffect(() => {
    if (!item) return;
    setName(item.name);
    setDescription(item.description);
    setQuantity(item.draft.quantity);
    setDays(item.draft.days);
    setPrice(Math.round((evaluatedPrice ?? item.draft.unitPrice) * 100) / 100);
    // Formularz tylko przy otwarciu okna dla pozycji — dalsze przeliczenia podglądu nie nadpisują wpisanych wartości.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const net = (quantity ?? 0) * (days ?? 0) * (price ?? 0);
  return (
    <Sheet visible={Boolean(item)} title="Edytuj pozycję" subtitle={item?.name} onClose={onClose} width={560}
      footer={<SheetActions onCancel={onClose} label="Zapisz"
        onConfirm={() => { if (item) onSave(item.key, { name, description, quantity: quantity ?? 1, days: days ?? 1, unitPrice: price ?? 0 }); }} />}>
      <Label>Nazwa</Label>
      <TextInput value={name} onChangeText={setName} style={kit.input} placeholder="Nazwa" placeholderTextColor={colors.text.tertiary} />
      <Label>Opis</Label>
      <TextInput value={description} onChangeText={setDescription} style={[kit.input, kit.multiline]} multiline placeholder="Opis"
        placeholderTextColor={colors.text.tertiary} textAlignVertical="top" />
      <View style={styles.fieldRow}>
        <View style={styles.field}><Label>Ilość</Label><NumberField value={quantity} onChange={setQuantity} /></View>
        <View style={styles.field}><Label>Dni</Label><NumberField value={days} onChange={setDays} /></View>
        <View style={styles.field}><Label>Cena jedn. netto</Label><NumberField value={price} onChange={setPrice} suffix="zł" /></View>
      </View>
      {item?.productId && !item.draft.modular ? <Text style={styles.muted}>Cena jednostkowa zawiera skonfigurowane dodatki produktu.</Text> : null}
      {item?.draft.modular ? (
        item.draft.modularManual ? (
          <View style={styles.gapSm}>
            <Text style={styles.muted}>Własna cena zestawu — zmiana konfiguracji jej nie nadpisze.</Text>
            <View style={kit.row}><SmallButton label="Użyj ceny z kalkulatora" icon="rotate-ccw" onPress={() => onCalculatorPrice(item.key)} /></View>
          </View>
        ) : <Text style={styles.muted}>Cena z kalkulatora zestawu. Wpisana cena stanie się własną ceną zestawu.</Text>
      ) : null}
      <Amounts net={net} taxPercent={taxPercent} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  gapSm: { gap: spacing.sm },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  centerText: { textAlign: 'center' },
  content: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
  contentWide: { paddingHorizontal: spacing.xl },
  section: { gap: spacing.sm, width: '100%', maxWidth: 980, alignSelf: 'center' },
  steps: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  step: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  stepNumber: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: glow(0.08) },
  stepNumberActive: { backgroundColor: colors.primary.gold },
  stepNumberText: { color: colors.text.secondary, fontSize: 14, fontWeight: '600' },
  stepNumberTextActive: { color: colors.background.primary },
  stepLabel: { color: colors.text.tertiary, fontSize: 14 },
  footer: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    borderTopWidth: 1, borderTopColor: colors.border.default, backgroundColor: colors.background.secondary,
  },
  footerSummary: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.sm },
  footerTotal: { color: colors.primary.gold, fontSize: 16, fontWeight: '700', textAlign: 'right' },
  title: { flexShrink: 1, color: colors.text.primary, fontFamily: typography.fontFamilies.heading, textTransform: 'uppercase', fontSize: 16, fontWeight: '400' },
  cardTitle: { color: colors.text.primary, fontSize: 15, fontWeight: '600' },
  text: { color: colors.text.primary, fontSize: 14 },
  muted: { color: colors.text.tertiary, fontSize: 13 },
  hint: { color: colors.text.tertiary, fontSize: 12 },
  accent: { color: colors.primary.gold },
  accentSmall: { color: colors.primary.gold, fontSize: 12 },
  accentStrong: { color: colors.primary.gold, fontSize: 14, fontWeight: '600' },
  price: { color: colors.primary.gold, fontSize: 14, fontWeight: '500' },
  net: { color: colors.primary.gold, fontSize: 15, fontWeight: '600' },
  big: { color: colors.primary.gold, fontSize: 22, fontWeight: '700' },
  success: { color: colors.status.success, fontSize: 14, fontWeight: '500' },
  warnText: { color: tone('#fbbf24'), fontSize: 13 },
  errorText: { color: colors.status.error, fontSize: 13 },
  typeRow: { flexDirection: 'row', gap: spacing.sm },
  typeCard: { flex: 1, gap: 4, padding: spacing.md, borderRadius: 12, borderWidth: 2, borderColor: withAlpha(colors.primary.gold, 0.2) },
  typeCardActive: { borderColor: colors.primary.gold, backgroundColor: glow(0.06) },
  box: { gap: spacing.sm, padding: spacing.md, borderRadius: 12, backgroundColor: shade(0.15), borderWidth: 1, borderColor: colors.border.default },
  warnBox: { backgroundColor: 'rgba(251,191,36,0.08)', borderColor: 'rgba(251,191,36,0.3)' },
  errorBox: { backgroundColor: 'rgba(239,68,68,0.08)', borderColor: colors.status.error },
  info: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, borderRadius: 10, backgroundColor: 'rgba(59,130,246,0.1)' },
  infoText: { color: tone('#93c5fd'), fontSize: 13 },
  fieldRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  field: { flexGrow: 1, flexBasis: 160, gap: 4 },
  numberField: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  suffix: { color: colors.text.tertiary, fontSize: 14, minWidth: 18 },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48, paddingHorizontal: spacing.md, borderRadius: 12,
    backgroundColor: shade(0.25), borderWidth: 1, borderColor: glow(0.1),
  },
  searchInput: { flex: 1, minHeight: 46, color: colors.text.primary, fontSize: 15 },
  chips: { gap: spacing.xs, paddingVertical: 2 },
  separator: { height: spacing.sm },
  productCard: {
    gap: spacing.sm, padding: spacing.md, borderRadius: 12, width: '100%', maxWidth: 980, alignSelf: 'center',
    backgroundColor: colors.background.tertiary, borderWidth: 1, borderColor: colors.border.default,
  },
  productCardActive: { borderColor: withAlpha(colors.primary.gold, 0.6) },
  productHead: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  thumb: { width: 84, height: 62, borderRadius: 8, backgroundColor: shade(0.25) },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, backgroundColor: colors.primary.gold },
  badgeText: { color: colors.background.primary, fontSize: 12, fontWeight: '600' },
  choice: { gap: 3, minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.sm + 2, paddingVertical: spacing.xs + 2, borderRadius: 10, backgroundColor: glow(0.05), borderWidth: 1, borderColor: 'transparent' },
  choiceWide: { width: '100%' },
  choiceActive: { borderColor: colors.primary.gold, backgroundColor: glow(0.09) },
  choiceHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  choiceName: { flexShrink: 1, color: colors.text.primary, fontSize: 14, fontWeight: '500' },
  itemCard: { gap: 6, padding: spacing.md, borderRadius: 12, backgroundColor: colors.background.tertiary, borderWidth: 1, borderColor: colors.border.default },
  itemHead: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  itemActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginTop: 4 },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  qty: { minWidth: 36, textAlign: 'center', color: colors.text.primary, fontSize: 16, fontWeight: '600' },
  empty: { alignItems: 'center', gap: spacing.sm, padding: spacing.xl, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border.default },
  totals: { gap: spacing.md },
  totalsWide: { flexDirection: 'row', alignItems: 'flex-start' },
  targetColumn: { width: 340 },
  divider: { height: 1, backgroundColor: colors.border.default },
  amounts: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.md },
  gapXs: { gap: 4 },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  link: { color: colors.primary.gold, fontSize: 14 },
  label: { color: colors.text.tertiary, fontSize: 12, textTransform: 'uppercase' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  aiBox: { gap: spacing.sm, padding: spacing.md, borderRadius: 12, backgroundColor: glow(0.04), borderWidth: 1, borderColor: withAlpha(colors.primary.gold, 0.3) },
  aiCard: { borderColor: withAlpha(colors.primary.gold, 0.35) },
  suggestion: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, borderRadius: 10, backgroundColor: shade(0.15),
    borderWidth: 1, borderColor: glow(0.06),
  },
});
