import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View,
  useWindowDimensions,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';

import ShowcaseConfigurator, { type ShowcaseConfiguratorTarget } from '../components/ShowcaseConfigurator';
import { Chip, Label, Segmented, SmallButton, kit, useNotice } from '../components/Inquiries/InquiryKit';
import { configureModular } from '../lib/offerWizardApi';
import {
  addOfferItem, itemCatalog, itemEditor, itemPreview, money, saveOfferAudience, updateOfferItem,
  type CatalogProduct, type ItemAddon, type ItemDraft, type ItemEditorData, type ItemPackage, type ItemPreview, type ItemVariant, type OfferAudience,
} from '../lib/offersApi';
import type { ShowcaseOfferConfiguration } from '../lib/showcaseShared';
import { colors, glow, shade, spacing, tone, typography, withAlpha } from '../theme';

/*
 * Dodawanie i edycja pozycji oferty w telefonie i na tablecie — 1:1 z oknem pozycji na Macu (`OfferItemSheet`) i w CRM
 * (`AddOfferItemModal`, `EditOfferItemModal`): wybór produktu z katalogu oferty (ceny z cennika oferty, produkty
 * z propozycji dodatkowych — przeniesienie do głównej listy), pakiet albo wariant (albo wycena pojedynczych elementów),
 * ilość ręczna albo z liczby osób / stołów, dni, cena, rabat, dodatki (ilość, cena, opcje), widoczność wariantów w PDF,
 * produkty ze sceną i LED przez dotykowy konfigurator (cena z kalkulatora albo własna), liczba osób oferty z przeliczeniem.
 * Wycenę liczy serwer (`itemPreview`, jak okna CRM), zapis `itemAdd` / `itemUpdate` (`/bridge/native/v1/offers`).
 */

export type OfferItemRouteParams = { offerId: string; itemId?: string };

const QUANTITY_SOURCES = [
  { id: 'manual', label: 'Ręcznie' }, { id: 'guests', label: 'Liczba osób' }, { id: 'tables', label: 'Liczba stołów' },
] as const;
const KIND_LABEL: Record<string, string> = { over_limit: 'Ponad limit w pakiecie', quantity: 'Ilość × cena', optional: 'Opcjonalny dodatek' };

const parseNumber = (value: string): number | null => {
  const clean = value.replace(/\s/g, '').replace(',', '.');
  if (!clean) return null;
  const number = Number(clean);
  return Number.isFinite(number) ? number : null;
};
const shown = (value: number | null) => (value == null ? '' : String(Math.round(value * 100) / 100).replace('.', ','));
const plain = (value: number) => new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 2 }).format(Number.isFinite(value) ? value : 0);
const payable = (addon: ItemAddon) => (addon.kind === 'optional' ? (addon.enabled ? 1 : 0)
  : addon.kind === 'over_limit' ? Math.max(0, (Number(addon.quantity) || 0) - (Number(addon.included_quantity) || 0)) : Number(addon.quantity) || 0);

function NumberField({ value, onChange, placeholder, suffix, editable = true }: {
  value: number | null; onChange: (value: number | null) => void; placeholder?: string; suffix?: string; editable?: boolean;
}) {
  const [text, setText] = useState(shown(value));
  useEffect(() => { setText((current) => (parseNumber(current) === value ? current : shown(value))); }, [value]);
  return (
    <View style={styles.numberField}>
      <TextInput value={text} editable={editable} keyboardType="decimal-pad" placeholder={placeholder} placeholderTextColor={colors.text.tertiary}
        style={[kit.input, styles.flex, !editable && kit.disabled]} onChangeText={(next) => { setText(next); onChange(parseNumber(next)); }} />
      {suffix ? <Text style={styles.suffix}>{suffix}</Text> : null}
    </View>
  );
}

export default function OfferItemScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<RouteProp<{ OfferItem: OfferItemRouteParams }, 'OfferItem'>>();
  const { offerId, itemId } = route.params;
  const editing = Boolean(itemId);
  const { width } = useWindowDimensions();
  const wide = width >= 760;
  const notice = useNotice();
  const [catalog, setCatalog] = useState<{ products: CatalogProduct[]; priceNotice: string | null } | null>(null);
  const [editor, setEditor] = useState<ItemEditorData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [productId, setProductId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ItemDraft | null>(null);
  const [preview, setPreview] = useState<ItemPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [audience, setAudience] = useState<OfferAudience | null>(null);
  const [audienceForm, setAudienceForm] = useState<OfferAudience>({ guestCount: null, guestsPerTable: 10, tableCount: null });
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [configTarget, setConfigTarget] = useState<ShowcaseConfiguratorTarget | null>(null);
  const [saving, setSaving] = useState(false);
  const calculator = useRef<number | null>(null);
  const revision = useRef(0);

  useEffect(() => {
    navigation.setOptions({ title: (editing ? 'Edycja pozycji' : 'Dodaj pozycję').toLocaleUpperCase('pl-PL') });
  }, [navigation, editing]);

  const applyAudience = (next: OfferAudience) => {
    setAudience(next);
    setAudienceForm(next);
  };

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      if (itemId) {
        const data = await itemEditor(offerId, itemId);
        setEditor(data);
        setDraft(data.draft);
        applyAudience(data.audience);
      } else {
        const data = await itemCatalog(offerId);
        setCatalog({ products: data.products, priceNotice: data.priceNotice });
        applyAudience(data.audience);
      }
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : 'Błąd podczas ładowania produktów');
    }
  }, [offerId, itemId]);
  useEffect(() => { void load(); }, [load]);

  const product = !editing && productId ? catalog?.products.find((entry) => entry.id === productId) ?? null : null;
  const productName = editor?.productName || product?.name || draft?.name || 'Pozycja';
  const variants: ItemVariant[] = editor?.variants ?? product?.variants ?? [];
  const packages: ItemPackage[] = editor?.packages ?? product?.packages ?? [];
  const productAddons: ItemAddon[] = editor?.productAddons ?? product?.productAddons ?? [];
  const modularProduct = editing ? Boolean(editor?.modular || draft?.modular) : Boolean(product?.modular);
  const awaitingConfiguration = modularProduct && !draft?.modular;

  // Wycena szkicu po każdej zmianie (z opóźnieniem; ostatnie zapytanie wygrywa).
  useEffect(() => {
    if (!draft || (!editing && !productId) || awaitingConfiguration) {
      setPreview(null);
      return undefined;
    }
    const current = ++revision.current;
    setPreviewing(true);
    const timer = setTimeout(() => {
      itemPreview(offerId, editing ? { itemId } : { productId: productId as string }, draft)
        .then((value) => { if (current === revision.current) { setPreview(value); setPreviewError(null); } })
        .catch((cause) => { if (current === revision.current) { setPreview(null); setPreviewError(cause instanceof Error ? cause.message : 'Nie udało się przeliczyć pozycji.'); } })
        .finally(() => { if (current === revision.current) setPreviewing(false); });
    }, 300);
    return () => clearTimeout(timer);
  }, [offerId, itemId, editing, productId, draft, audience, awaitingConfiguration]);

  const update = (patch: Partial<ItemDraft>) => setDraft((current) => (current ? { ...current, ...patch } : current));

  const choose = (entry: CatalogProduct) => {
    setProductId(entry.id);
    setPreview(null);
    calculator.current = null;
    setDraft(entry.initial);
    // Produkt ze sceną albo LED: konfiguracja z propozycji albo nowa z karty produktu.
    if (entry.modular) {
      setConfigTarget({ productId: entry.id, productName: entry.name, snapshot: entry.initial.modular ?? null, quantity: entry.initial.quantity || 1, lineKey: 'item', item: null });
    }
  };

  const selectVariant = (variant: ItemVariant) => setDraft((current) => (current ? {
    ...current, variantId: variant.id, quantitySource: variant.quantitySource, unitPrice: current.variantPrices[variant.id] ?? variant.priceNet,
    ...(editing ? { name: `${productName} — ${variant.name}` } : {}),
  } : current));

  /** Wybór pakietu (jak `handleSelectPackage`): ilość 1, cena pakietu, dodatki pakietu. */
  const selectPackage = (option: ItemPackage) => setDraft((current) => (current ? {
    ...current, packageId: option.id, quantity: 1, quantitySource: 'manual', variantId: null, unitPrice: option.priceNet,
    addons: option.includeProductAddons ? productAddons.map((addon) => ({ ...addon })) : [],
    ...(editing ? { name: `${productName} — ${option.name}` } : {}),
  } : current));

  /** „Wycena pojedynczych elementów zamiast pakietu”: pierwszy wariant albo cena produktu i dodatki produktu. */
  const selectIndividual = () => setDraft((current) => {
    if (!current) return current;
    const variant = variants[0];
    return {
      ...current, packageId: '', variantId: variant?.id ?? null,
      quantitySource: variant?.quantitySource ?? editor?.productQuantitySource ?? product?.quantitySource ?? 'manual',
      unitPrice: variant?.priceNet ?? editor?.productBasePrice ?? product?.basePrice ?? 0, addons: productAddons.map((addon) => ({ ...addon })),
      ...(editing ? { name: variant ? `${productName} — ${variant.name}` : productName } : {}),
    };
  });

  /** Konfiguracja zestawu (jak `applyConfiguration` na Macu): pierwsza konfiguracja czyści pakiet, wariant i dodatki. */
  const applyConfiguration = (configuration: ShowcaseOfferConfiguration) => {
    const { snapshot, view } = configuration;
    calculator.current = view.calculatorTotal;
    setDraft((current) => {
      if (!current) return current;
      const next: ItemDraft = { ...current };
      if (!current.modular) {
        Object.assign(next, { packageId: '', variantId: null, variantPrices: {}, addons: [], quantitySource: 'manual', showVariants: false, showVariantPrices: false });
        if (next.modularManual == null) next.modularManual = false;
        if (editing) next.quantity = 1;
      }
      next.modular = snapshot;
      if (editing && view.title) next.name = view.title;
      if (next.modularManual !== true) next.unitPrice = view.calculatorTotal ?? 0;
      return next;
    });
    setConfigTarget(null);
  };

  const saveAudience = async () => {
    if (!audience) return;
    const valid = (value: number | null) => value == null || (Number.isInteger(value) && value >= 1 && value <= 100000);
    if (!valid(audienceForm.guestCount) || !valid(audienceForm.tableCount) || !Number.isInteger(audienceForm.guestsPerTable)
      || audienceForm.guestsPerTable < 1 || audienceForm.guestsPerTable > 100) {
      notice.notify('Podaj całkowitą liczbę osób i stołów oraz od 1 do 100 osób przy stole.', true);
      return;
    }
    if (preview?.audienceRequired && audienceForm.guestCount == null) {
      notice.notify('Wpisz liczbę osób, aby obliczyć cenę tego pakietu.', true);
      return;
    }
    const next = await notice.run('Zapisuję liczbę osób…', () => saveOfferAudience(offerId, audienceForm, audience), 'Zapisano dane uczestników. Cena została przeliczona.');
    if (next) applyAudience(next);
    else void load();
  };

  const save = async (move = false) => {
    if (!draft) return;
    setSaving(true);
    const result = editing
      ? await notice.run('Zapisuję pozycję…', () => updateOfferItem(offerId, itemId as string, draft), 'Pozycja zaktualizowana')
      : productId ? await notice.run('Dodaję pozycję…', () => addOfferItem(offerId, productId, draft, move), 'Pozycja dodana do oferty') : null;
    setSaving(false);
    if (result) navigation.goBack();
  };

  const confirmSave = () => {
    if (!editing && product?.proposal) {
      Alert.alert('Produkt w propozycjach dodatkowych', `„${product.name}” jest w propozycjach dodatkowych. Przenieść go do głównej listy oferty?`, [
        { text: 'Anuluj', style: 'cancel' },
        { text: 'Przenieś do głównej listy', onPress: () => void save(true) },
      ]);
      return;
    }
    void save(false);
  };

  // ── Widok ──────────────────────────────────────────────────────────────────────────────────────────────────────────

  if ((editing && !editor) || (!editing && !catalog)) {
    return (
      <View style={[styles.screen, styles.center]}>
        {loadError ? (
          <>
            <Feather name="alert-circle" size={28} color={colors.status.error} />
            <Text style={[styles.muted, styles.centerText]}>{loadError}</Text>
            <SmallButton label="Spróbuj ponownie" icon="refresh-cw" primary onPress={() => void load()} />
          </>
        ) : <ActivityIndicator color={colors.primary.gold} size="large" />}
        {notice.overlay}
      </View>
    );
  }

  // Dodawanie — wybór produktu
  if (!editing && !draft) {
    const query = search.trim().toLocaleLowerCase('pl-PL');
    const all = catalog?.products ?? [];
    const categories = Array.from(new Set(all.map((entry) => entry.category).filter((name): name is string => Boolean(name))));
    const rows = all.filter((entry) => (category === 'all' || entry.category === category)
      && (!query || `${entry.name} ${entry.description}`.toLocaleLowerCase('pl-PL').includes(query)));
    return (
      <View style={styles.screen}>
        <ScrollView contentContainerStyle={[styles.content, wide && styles.contentWide]} keyboardShouldPersistTaps="handled">
          <View style={styles.section}>
            <Text style={styles.title}>Wybierz produkt</Text>
            {catalog?.priceNotice ? <Text style={styles.hint}>{catalog.priceNotice}</Text> : null}
            <View style={styles.search}>
              <Feather name="search" size={16} color={colors.text.tertiary} />
              <TextInput value={search} onChangeText={setSearch} style={styles.searchInput} placeholder="Nazwa produktu..." placeholderTextColor={colors.text.tertiary} autoCorrect={false} />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              <Chip label="Wszystkie" active={category === 'all'} onPress={() => setCategory('all')} />
              {categories.map((name) => <Chip key={name} label={name} active={category === name} onPress={() => setCategory(name)} />)}
            </ScrollView>
            {rows.length ? rows.map((entry) => {
              const prices = [...entry.packages.map((option) => option.priceNet), ...entry.variants.map((variant) => variant.priceNet)].filter((value) => value > 0);
              return (
                <TouchableOpacity key={entry.id} onPress={() => choose(entry)} style={styles.productRow} accessibilityRole="button">
                  {entry.imageUrl ? <Image source={{ uri: entry.imageUrl }} style={styles.thumb} resizeMode="cover" /> : (
                    <View style={[styles.thumb, styles.thumbEmpty]}><Feather name="package" size={20} color={colors.text.tertiary} /></View>
                  )}
                  <View style={styles.flex}>
                    <Text style={styles.cardTitle}>{entry.name}</Text>
                    {entry.category ? <Text style={styles.accentSmall}>{entry.category}</Text> : null}
                    {entry.proposal ? <Text style={styles.accentSmall}>W propozycjach dodatkowych</Text> : null}
                    {entry.description ? <Text style={styles.muted} numberOfLines={2}>{entry.description}</Text> : null}
                  </View>
                  <Text style={styles.price}>{entry.modular ? 'Konfigurator' : prices.length ? `od ${money(Math.min(...prices))}` : money(entry.basePrice)}</Text>
                </TouchableOpacity>
              );
            }) : <Text style={styles.muted}>{all.length ? 'Brak produktów dla tych filtrów.' : 'Wszystkie produkty katalogu są już w ofercie.'}</Text>}
          </View>
        </ScrollView>
        {notice.overlay}
      </View>
    );
  }

  if (!draft) return null;
  const packageSelected = Boolean(draft.packageId);
  const manualQuantity = draft.quantitySource === 'manual' || packageSelected;
  const showAudience = Boolean(preview?.audienceRequired || preview?.needsTables || preview?.packageAudiencePricing || draft.quantitySource !== 'manual');

  const updateAddon = (index: number, patch: Partial<ItemAddon>) =>
    update({ addons: draft.addons.map((addon, position) => (position === index ? { ...addon, ...patch } : addon)) });

  return (
    <View style={styles.screen}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}>
        <ScrollView contentContainerStyle={[styles.content, wide && styles.contentWide]} keyboardShouldPersistTaps="handled">
          <View style={styles.section}>
            <View style={styles.card}>
              <View style={styles.headRow}>
                <View style={styles.flex}>
                  <Text style={styles.title}>{productName}</Text>
                  {editing && editor?.productName && editor.productName !== draft.name ? <Text style={styles.muted}>Produkt bazowy: {editor.productName}</Text> : null}
                </View>
                {!editing ? <SmallButton label="Zmień produkt" icon="repeat" onPress={() => { setDraft(null); setProductId(null); setPreview(null); }} /> : null}
              </View>
              {editing ? (
                <>
                  <Label>Nazwa pozycji</Label>
                  <TextInput value={draft.name ?? ''} onChangeText={(name) => update({ name })} style={kit.input} placeholder="Nazwa pozycji" placeholderTextColor={colors.text.tertiary} />
                </>
              ) : null}
            </View>

            {modularProduct || editor?.canUseConfigurator ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Konfiguracja zestawu (scena, LED)</Text>
                {awaitingConfiguration ? <Text style={styles.warning}>Skonfiguruj zestaw, aby wycenić pozycję.</Text> : null}
                {editing && !draft.modular && editor?.canUseConfigurator ? (
                  <Text style={styles.muted}>Ta pozycja zachowuje wcześniejszą wycenę. Możesz świadomie zastąpić ją konfiguracją według obecnego cennika produktu.</Text>
                ) : null}
                <View style={kit.row}>
                  <SmallButton label={draft.modular ? 'Konfiguruj zestaw' : editing ? 'Przejdź na konfigurator' : 'Skonfiguruj zestaw'} icon="sliders" primary
                    onPress={() => setConfigTarget({
                      productId: editor?.productId || productId || '', productName, snapshot: (draft.modular as Record<string, unknown> | null) ?? null,
                      quantity: draft.quantity || 1, lineKey: 'item', item: null,
                    })} />
                  {draft.modular && draft.modularManual ? (
                    <SmallButton label="Użyj ceny z kalkulatora" icon="rotate-ccw" onPress={() => update({ modularManual: false, ...(calculator.current != null ? { unitPrice: calculator.current } : {}) })} />
                  ) : null}
                </View>
                {draft.modular ? <Text style={styles.hint}>{draft.modularManual ? 'Własna cena zestawu — zmiana konfiguracji jej nie nadpisze.' : 'Cena z kalkulatora zestawu. Wpisana cena stanie się własną ceną zestawu.'}</Text> : null}
              </View>
            ) : null}

            {!draft.modular && packages.length ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Pakiet</Text>
                <Text style={styles.muted}>Cena pakietu obejmuje jego zakres. Dostępne dodatki wybierzesz osobno poniżej.</Text>
                {packages.map((option) => {
                  const active = draft.packageId === option.id;
                  return (
                    <TouchableOpacity key={option.id} onPress={() => selectPackage(option)} style={[styles.choice, active && styles.choiceActive]} accessibilityRole="radio" accessibilityState={{ selected: active }}>
                      <View style={styles.choiceHead}>
                        <Feather name={active ? 'check-circle' : 'circle'} size={18} color={active ? colors.primary.gold : colors.text.tertiary} />
                        <Text style={[styles.choiceName, active && styles.accent]}>{option.name}</Text>
                        <Text style={styles.price}>{option.priceOnRequest && option.priceNet <= 0 ? 'Wycena indywidualna' : money(option.priceNet)}</Text>
                      </View>
                      {option.included ? <Text style={styles.muted} numberOfLines={3}>{option.included}</Text> : null}
                      {active && option.resourcesMissing ? <Text style={styles.warning}>Pakiet w tej ofercie nie ma zapisanej konfiguracji sprzętu i obsady — uzupełnij ją w CRM przed akceptacją.</Text> : null}
                    </TouchableOpacity>
                  );
                })}
                {editor?.allowIndividual !== false ? (
                  <TouchableOpacity onPress={selectIndividual} style={[styles.choice, !packageSelected && styles.choiceActive]} accessibilityRole="radio" accessibilityState={{ selected: !packageSelected }}>
                    <View style={styles.choiceHead}>
                      <Feather name={!packageSelected ? 'check-circle' : 'circle'} size={18} color={!packageSelected ? colors.primary.gold : colors.text.tertiary} />
                      <Text style={[styles.choiceName, !packageSelected && styles.accent]}>Wycena pojedynczych elementów zamiast pakietu</Text>
                    </View>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}

            {!draft.modular && !packageSelected && variants.length ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Wariant</Text>
                <View style={kit.wrap}>
                  {variants.map((variant) => (
                    <Chip key={variant.id} label={`${variant.name} · ${money(draft.variantPrices[variant.id] ?? variant.priceNet)}`} active={draft.variantId === variant.id} onPress={() => selectVariant(variant)} />
                  ))}
                </View>
                <View style={styles.switchRow}>
                  <Text style={[styles.text, styles.flex]}>Pokaż wszystkie warianty w PDF</Text>
                  <Switch value={draft.showVariants} onValueChange={(showVariants) => update({ showVariants })} trackColor={{ false: shade(0.4), true: colors.primary.gold }} thumbColor={colors.white} />
                </View>
                <View style={styles.switchRow}>
                  <Text style={[styles.text, styles.flex]}>Pokaż ceny wariantów w PDF</Text>
                  <Switch value={draft.showVariantPrices} onValueChange={(showVariantPrices) => update({ showVariantPrices })} trackColor={{ false: shade(0.4), true: colors.primary.gold }} thumbColor={colors.white} />
                </View>
              </View>
            ) : null}

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Szczegóły pozycji</Text>
              <View style={styles.fieldRow}>
                <View style={styles.field}>
                  <Label>Ilość</Label>
                  <NumberField value={manualQuantity ? draft.quantity : preview?.quantity ?? draft.quantity} editable={manualQuantity}
                    onChange={(value) => update({ quantity: value != null && value > 0 ? value : 1 })} />
                </View>
                <View style={styles.field}>
                  <Label>Liczba dni</Label>
                  <NumberField value={draft.days} onChange={(value) => update({ days: value != null && value >= 1 ? Math.trunc(value) : 1 })} />
                </View>
                <View style={styles.field}>
                  <Label>{draft.addons.length ? 'Cena bazowa netto / dzień' : 'Cena jednostkowa netto / dzień'}</Label>
                  <NumberField value={draft.unitPrice} suffix="zł"
                    onChange={(value) => update({ unitPrice: value != null && value >= 0 ? value : 0, ...(draft.modular ? { modularManual: true } : {}) })} />
                </View>
                <View style={styles.field}>
                  <Label>Rabat %</Label>
                  <NumberField value={draft.discountPercent} suffix="%" onChange={(value) => update({ discountPercent: value != null ? Math.min(100, Math.max(0, value)) : 0 })} />
                </View>
              </View>
              {!packageSelected && !draft.modular ? (
                <>
                  <Label>Sposób wyliczania ilości</Label>
                  <Segmented value={(['guests', 'tables'].includes(draft.quantitySource) ? draft.quantitySource : 'manual') as 'manual' | 'guests' | 'tables'}
                    options={QUANTITY_SOURCES} onChange={(quantitySource) => update({ quantitySource })} />
                </>
              ) : null}
              {preview?.audienceNote ? <Text style={styles.hint}>{preview.audienceNote}</Text> : null}
            </View>

            {showAudience && audience ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Liczba osób oferty</Text>
                <Text style={styles.muted}>Uzupełnij tutaj dane do wyceny. Zapis dotyczy całej oferty i przelicza jej powiązane pozycje.</Text>
                <View style={styles.fieldRow}>
                  <View style={styles.field}>
                    <Label>Liczba osób</Label>
                    <NumberField value={audienceForm.guestCount} placeholder="Nie ustalono" onChange={(guestCount) => setAudienceForm((value) => ({ ...value, guestCount }))} />
                  </View>
                  <View style={styles.field}>
                    <Label>Osób przy stole</Label>
                    <NumberField value={audienceForm.guestsPerTable} placeholder="10" onChange={(perTable) => setAudienceForm((value) => ({ ...value, guestsPerTable: perTable ?? 10 }))} />
                  </View>
                  <View style={styles.field}>
                    <Label>Liczba stołów</Label>
                    <NumberField value={audienceForm.tableCount} placeholder="Oblicz automatycznie" onChange={(tableCount) => setAudienceForm((value) => ({ ...value, tableCount }))} />
                  </View>
                </View>
                {audienceForm.guestCount !== audience.guestCount || audienceForm.tableCount !== audience.tableCount || audienceForm.guestsPerTable !== audience.guestsPerTable ? (
                  <Text style={styles.warning}>Zapisz liczbę osób, aby przeliczyć wycenę.</Text>
                ) : null}
                <View style={kit.row}><SmallButton label="Zapisz liczbę osób i przelicz" icon="save" onPress={() => void saveAudience()} /></View>
              </View>
            ) : null}

            {!draft.modular && draft.addons.length ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Dodatki</Text>
                <Text style={styles.muted}>Ustawienia dotyczą tylko tej oferty. Ilości dodatków odnoszą się do jednego pakietu; liczba pakietów mnoży cały zakres.</Text>
                {draft.addons.map((addon, index) => {
                  const automatic = addon.kind !== 'optional' && (addon.quantity_source ?? 'manual') !== 'manual';
                  const onRequest = addon.price_on_request === true && (Number(addon.unit_price) || 0) <= 0;
                  return (
                    <View key={addon.id || index} style={styles.addon}>
                      <View style={styles.headRow}>
                        <View style={styles.flex}>
                          <Text style={styles.text}>{addon.name || 'Dodatek'}</Text>
                          <Text style={styles.hint}>{KIND_LABEL[addon.kind] || addon.kind} · {addon.unit || 'szt.'}{automatic ? ' · ilość z liczby osób / stołów' : ''}</Text>
                        </View>
                        {addon.kind === 'optional' ? (
                          <Switch value={addon.enabled === true} onValueChange={(enabled) => updateAddon(index, { enabled })} trackColor={{ false: shade(0.4), true: colors.primary.gold }} thumbColor={colors.white} />
                        ) : null}
                        <TouchableOpacity onPress={() => update({ addons: draft.addons.filter((_, position) => position !== index) })} style={styles.iconButton} accessibilityLabel={`Usuń dodatek ${addon.name}`}>
                          <Feather name="trash-2" size={18} color={colors.status.error} />
                        </TouchableOpacity>
                      </View>
                      <View style={styles.fieldRow}>
                        {addon.kind !== 'optional' ? (
                          <View style={styles.field}>
                            <Label>{addon.kind === 'over_limit' ? `Potrzebna ilość (w pakiecie: ${plain(Number(addon.included_quantity) || 0)})` : 'Ilość'}</Label>
                            <NumberField value={Number(addon.quantity) || 0} editable={!automatic} onChange={(value) => updateAddon(index, { quantity: value ?? 0 })} />
                          </View>
                        ) : null}
                        <View style={styles.field}>
                          <Label>{addon.kind === 'optional' ? 'Cena dodatku netto' : 'Cena za jednostkę netto'}</Label>
                          <NumberField value={Number(addon.unit_price) || 0} suffix="zł" placeholder={addon.price_on_request ? 'Do wyceny' : ''}
                            onChange={(value) => updateAddon(index, { unit_price: value ?? 0 })} />
                        </View>
                      </View>
                      {onRequest ? (
                        <Text style={payable(addon) > 0 ? styles.error : styles.hint}>{payable(addon) > 0 ? 'Wpisz uzgodnioną cenę, aby zapisać ofertę. Ta opcja nie jest bezpłatna.' : 'Opcja do indywidualnej wyceny. Cenę uzupełnisz po jej wybraniu.'}</Text>
                      ) : (
                        <Text style={styles.hint}>Płatna ilość: {plain(payable(addon))} × {money(Number(addon.unit_price) || 0)} = {money(payable(addon) * (Number(addon.unit_price) || 0))}</Text>
                      )}
                    </View>
                  );
                })}
              </View>
            ) : null}

            <View style={[styles.card, styles.previewCard]}>
              <View style={styles.headRow}>
                <Text style={[styles.cardTitle, styles.flex]}>Wycena</Text>
                {previewing ? <ActivityIndicator size="small" color={colors.primary.gold} /> : null}
              </View>
              {preview ? (
                <>
                  {[
                    ['Ilość', plain(preview.quantity)],
                    ['Cena jednostkowa (z dodatkami)', money(preview.configuredPrice)],
                    ['Wartość', money(preview.subtotal)],
                    ...(preview.discountAmount > 0 ? [['Rabat', `− ${money(preview.discountAmount)}`]] : []),
                    ['Netto', money(preview.total)],
                    ['VAT', money(preview.vat)],
                  ].map(([label, value]) => (
                    <View key={label} style={styles.previewRow}><Text style={[styles.muted, styles.flex]}>{label}</Text><Text style={styles.text}>{value}</Text></View>
                  ))}
                  <View style={styles.previewRow}><Text style={[styles.cardTitle, styles.flex]}>Brutto</Text><Text style={styles.gross}>{money(preview.gross)}</Text></View>
                  {preview.error ? <Text style={styles.error}>{preview.error}</Text> : null}
                  {preview.packageResourcesMissing ? <Text style={styles.warning}>Wybrany pakiet nie ma konfiguracji sprzętu i obsady — uzupełnij ją w CRM przed akceptacją.</Text> : null}
                </>
              ) : previewError ? <Text style={styles.error}>{previewError}</Text> : awaitingConfiguration ? <Text style={styles.muted}>Wycena po skonfigurowaniu zestawu.</Text> : <Text style={styles.muted}>Przeliczam…</Text>}
            </View>
          </View>
        </ScrollView>
        <View style={styles.footer}>
          <SmallButton label="Anuluj" icon="x" disabled={saving} onPress={() => navigation.goBack()} />
          <View style={styles.flex} />
          <TouchableOpacity onPress={confirmSave} disabled={saving || awaitingConfiguration || Boolean(preview?.error)}
            style={[kit.primary, (saving || awaitingConfiguration || Boolean(preview?.error)) && kit.disabled]} accessibilityRole="button">
            {saving ? <ActivityIndicator size="small" color={colors.background.primary} /> : <Feather name="check" size={18} color={colors.background.primary} />}
            <Text style={kit.primaryText}>{editing ? 'Zapisz zmiany' : 'Dodaj do oferty'}</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
      <ShowcaseConfigurator target={configTarget} accent={colors.primary.gold} surface={colors.background.primary} configure={configureModular}
        onClose={() => setConfigTarget(null)} onSave={(configuration) => applyConfiguration(configuration)} />
      {notice.overlay}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background.primary },
  flex: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  centerText: { textAlign: 'center' },
  content: { padding: spacing.md, paddingBottom: spacing.xl },
  contentWide: { paddingHorizontal: spacing.xl },
  section: { gap: spacing.md, width: '100%', maxWidth: 860, alignSelf: 'center' },
  card: { gap: spacing.sm, padding: spacing.md, borderRadius: 14, backgroundColor: colors.background.tertiary, borderWidth: 1, borderColor: colors.border.default },
  previewCard: { borderColor: withAlpha(colors.primary.gold, 0.35) },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  title: { color: colors.text.primary, fontFamily: typography.fontFamilies.heading, textTransform: 'uppercase', fontSize: 16, fontWeight: '400' },
  cardTitle: { color: colors.text.primary, fontSize: 15, fontWeight: '600' },
  text: { color: colors.text.primary, fontSize: 14 },
  muted: { color: colors.text.tertiary, fontSize: 13 },
  hint: { color: colors.text.tertiary, fontSize: 12 },
  accent: { color: colors.primary.gold },
  accentSmall: { color: colors.primary.gold, fontSize: 12 },
  price: { color: colors.primary.gold, fontSize: 14, fontWeight: '600' },
  gross: { color: colors.primary.gold, fontSize: 18, fontWeight: '700' },
  warning: { color: tone('#fbbf24'), fontSize: 13 },
  error: { color: colors.status.error, fontSize: 13 },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 46, paddingHorizontal: spacing.md, borderRadius: 12,
    backgroundColor: shade(0.25), borderWidth: 1, borderColor: glow(0.1),
  },
  searchInput: { flex: 1, minHeight: 44, color: colors.text.primary, fontSize: 15 },
  chips: { gap: spacing.xs },
  productRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, minHeight: 64, borderRadius: 12,
    backgroundColor: colors.background.tertiary, borderWidth: 1, borderColor: colors.border.default,
  },
  thumb: { width: 64, height: 48, borderRadius: 8, backgroundColor: shade(0.25) },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center' },
  choice: { gap: 4, minHeight: 48, justifyContent: 'center', padding: spacing.sm, borderRadius: 10, backgroundColor: glow(0.04), borderWidth: 1, borderColor: 'transparent' },
  choiceActive: { borderColor: colors.primary.gold, backgroundColor: glow(0.08) },
  choiceHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  choiceName: { flex: 1, color: colors.text.primary, fontSize: 14, fontWeight: '500' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
  fieldRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  field: { flexGrow: 1, flexBasis: 150, gap: 4 },
  numberField: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  suffix: { color: colors.text.tertiary, fontSize: 14, minWidth: 18 },
  addon: { gap: 6, padding: spacing.sm, borderRadius: 10, backgroundColor: shade(0.15), borderWidth: 1, borderColor: glow(0.06) },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  footer: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    borderTopWidth: 1, borderTopColor: colors.border.default, backgroundColor: colors.background.secondary,
  },
});
