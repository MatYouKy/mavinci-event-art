import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator, Alert, Image, Linking, Modal, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { WebView } from 'react-native-webview';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import ImageGalleryViewer, { type ViewerImage } from '../ImageViewer/ImageGalleryViewer';
import { afterModal, type useNotice } from '../Inquiries/InquiryKit';
import {
  COMPATIBILITY, dateTimeLabel, dayLabel, depreciatedValue, fetchUnitEvents, fileSizeLabel, historyField, moneyLabel, numberLabel,
  unitEventType, unitStatus, uploadEquipmentPhoto, warehouseAction,
  type EquipmentDetailData, type WarehouseCompatible, type WarehouseFile, type WarehouseNames, type WarehouseUnit,
  type WarehouseUnitEvent,
} from '../../lib/warehouseApi';
import {
  VISUAL_AXIS_ROLES, visualCaptureText, visualCoverageText, visualDimensionLabel, visualFixtureMountLabel, visualFixtureTypeLabel, visualKindLabel, visualLightText,
  visualMappText, visualSpeakerStackLabel, type VisualAxis,
} from '../../lib/equipmentVisualProfile';
import { borderRadius, colors, spacing, tone, withAlpha } from '../../theme';

/*
 * Zakładki karty sprzętu w telefonie — jak `/crm/equipment/[id]` i `EquipmentCardView` na Macu: Podstawowe, Parametry
 * techniczne, Informacje zakupowe, Skład zestawu (bez przewodów), Jednostki, Galeria, Pliki, Wizualizacja (katalog wizualizatora —
 * odczyt; wpis zmienia się w CRM albo na Macu), Historia. Zdjęcia (miniatura,
 * galeria, jednostki, zdarzenia jednostek, pliki-zdjęcia) otwierają się w podglądzie z powiększaniem. Zarządzający magazynem
 * dodają zdjęcia do galerii (aparat, galeria telefonu), ustawiają zdjęcie główne i usuwają zdjęcia.
 */

export type EquipmentTabId = 'details' | 'technical' | 'purchase' | 'components' | 'units' | 'gallery' | 'files' | 'visual' | 'history';

export function equipmentTabs(detail: EquipmentDetailData): { id: EquipmentTabId; label: string }[] {
  const units = detail.cable ? detail.cableStockQuantity : detail.units.length;
  const tabs: { id: EquipmentTabId; label: string }[] = [
    { id: 'details', label: 'Podstawowe' },
    { id: 'technical', label: 'Parametry techniczne' },
    { id: 'purchase', label: 'Informacje zakupowe' },
    { id: 'components', label: `Skład zestawu (${detail.counts.components})` },
    { id: 'units', label: `Jednostki (${units})` },
    { id: 'gallery', label: `Galeria (${detail.images.length})` },
    { id: 'files', label: `Pliki (${detail.files.length})` },
    { id: 'visual', label: 'Wizualizacja' },
    { id: 'history', label: 'Historia' },
  ];
  // Przewód nie ma składu zestawu (jak w CRM).
  return detail.cable ? tabs.filter((tab) => tab.id !== 'components') : tabs;
}

// MARK: Wspólne elementy

export function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {action}
      </View>
      {children}
    </View>
  );
}

export function InfoRow({ icon, label, value, color }: { icon: React.ComponentProps<typeof Feather>['name']; label: string; value: string; color?: string }) {
  if (!value) return null;
  return (
    <View style={styles.infoRow}>
      <Feather name={icon} size={14} color={colors.text.tertiary} />
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={[styles.infoValue, color ? { color } : null]}>{value}</Text>
    </View>
  );
}

function Empty({ icon, text }: { icon: React.ComponentProps<typeof Feather>['name']; text: string }) {
  return (
    <View style={styles.empty}>
      <Feather name={icon} size={32} color={colors.text.tertiary} />
      <Text style={styles.emptyText}>{text}</Text>
    </View>
  );
}

function Badge({ label, color }: { label: string; color: string }) {
  return (
    <View style={[styles.badge, { borderColor: withAlpha(color, 0.4), backgroundColor: withAlpha(color, 0.12) }]}>
      <Text style={[styles.badgeText, { color }]}>{label}</Text>
    </View>
  );
}

/** Miniatura otwierana w podglądzie z powiększaniem. */
function Thumb({ uri, size = 44, onPress }: { uri: string | null; size?: number; onPress?: () => void }) {
  if (!uri) {
    return (
      <View style={[styles.thumb, { width: size, height: size }]}>
        <Feather name="package" size={size / 2.4} color={colors.text.tertiary} />
      </View>
    );
  }
  return (
    <TouchableOpacity onPress={onPress} disabled={!onPress} accessibilityLabel="Powiększ zdjęcie">
      <Image source={{ uri }} style={[styles.thumb, { width: size, height: size }]} />
    </TouchableOpacity>
  );
}

const categoryPath = (detail: EquipmentDetailData, names: WarehouseNames | null) => {
  const category = detail.categoryId ? names?.categories.get(detail.categoryId) : null;
  if (!category) return '';
  const parent = category.parentId ? names?.categories.get(category.parentId) : null;
  return parent ? `${parent.name} › ${category.name}` : category.name;
};

// MARK: Podstawowe

export function DetailsTab({ detail, names, onOpenImage }: {
  detail: EquipmentDetailData;
  names: WarehouseNames | null;
  onOpenImage: (uri: string) => void;
}) {
  const location = detail.locationId ? names?.locations.get(detail.locationId) ?? '' : '';
  return (
    <>
      {detail.thumbnailUrl ? (
        <TouchableOpacity style={styles.hero} onPress={() => onOpenImage(detail.thumbnailUrl!)} accessibilityLabel="Powiększ zdjęcie">
          <Image source={{ uri: detail.thumbnailUrl }} style={styles.heroImage} resizeMode="contain" />
          <View style={styles.zoomHint}>
            <Feather name="maximize-2" size={13} color="#ffffff" />
            <Text style={styles.zoomHintText}>Powiększ</Text>
          </View>
        </TouchableOpacity>
      ) : null}
      <Section title="Informacje">
        <View style={styles.infoGrid}>
          <InfoRow icon="folder" label="Kategoria" value={categoryPath(detail, names)} />
          <InfoRow icon="tag" label="Marka" value={detail.brand} />
          <InfoRow icon="cpu" label="Model" value={detail.model} />
          <InfoRow icon="hash" label="Nr seryjny" value={detail.serialNumber} />
          <InfoRow icon="maximize" label="Kod kreskowy" value={detail.barcode} />
          <InfoRow icon="map-pin" label="Lokalizacja" value={location} />
          <InfoRow
            icon="activity"
            label="Status"
            value={detail.active ? 'Aktywny' : 'Nieaktywny'}
            color={detail.active ? tone('#4ade80') : colors.text.tertiary}
          />
        </View>
      </Section>
      {detail.requiresPreCheck ? (
        <View style={styles.section}>
          <View style={styles.preCheck}>
            <View style={styles.row}>
              <Feather name="alert-triangle" size={16} color={colors.status.warning} />
              <Text style={styles.preCheckTitle}>Sprawdzić stan przed każdym wydaniem</Text>
            </View>
            <Text style={styles.bodyText}>
              {detail.preCheckInstructions || 'Instrukcja testu nie została dodana. Sprawdź działanie sprzętu przed wydaniem.'}
            </Text>
            <Text style={styles.muted}>Każdy event z tym sprzętem dostaje krok „Sprawdź stan” dla magazynu.</Text>
          </View>
        </View>
      ) : null}
      {detail.description ? (
        <Section title="Opis">
          <Text style={styles.bodyText}>{detail.description}</Text>
        </Section>
      ) : null}
      {detail.manualUrl ? (
        <TouchableOpacity style={styles.link} onPress={() => void Linking.openURL(detail.manualUrl)}>
          <Feather name="external-link" size={16} color={colors.primary.gold} />
          <Text style={styles.linkText}>Instrukcja obsługi</Text>
        </TouchableOpacity>
      ) : null}
      {detail.notes ? (
        <Section title="Notatki">
          <Text style={styles.bodyText}>{detail.notes}</Text>
        </Section>
      ) : null}
    </>
  );
}

// MARK: Parametry techniczne

export function TechnicalTab({ detail, names }: { detail: EquipmentDetailData; names: WarehouseNames | null }) {
  const dims = detail.dimensions;
  const dimensions = dims && (dims.length || dims.width || dims.height)
    ? `${[dims.length, dims.width, dims.height].map((value) => (value == null ? '—' : numberLabel(value))).join(' × ')} cm`
    : '';
  const power = detail.power;
  const connector = (id: string | null) => (id ? names?.connectors.get(id) ?? '' : '');
  const hasPower = power.watts != null || power.amps != null || Boolean(power.inputConnectorId || power.outputConnectorId || power.notes);
  return (
    <>
      <Section title="Wymiary i waga">
        {detail.weightKg == null && !dimensions ? <Text style={styles.muted}>Nie podano wymiarów ani wagi.</Text> : null}
        <View style={styles.infoGrid}>
          <InfoRow icon="box" label="Waga" value={detail.weightKg != null ? `${numberLabel(detail.weightKg)} kg` : ''} />
          <InfoRow icon="maximize-2" label="Wymiary (dł. × szer. × wys.)" value={dimensions} />
        </View>
      </Section>
      {detail.cable ? (
        <Section title="Przewód">
          <View style={styles.infoGrid}>
            <InfoRow icon="link" label="Długość" value={detail.cable.lengthMeters != null ? `${numberLabel(detail.cable.lengthMeters)} m` : ''} />
            <InfoRow icon="log-in" label="Wtyk wejściowy" value={detail.cable.connectorIn} />
            <InfoRow icon="log-out" label="Wtyk wyjściowy" value={detail.cable.connectorOut} />
            <InfoRow icon="layers" label="Na stanie" value={`${detail.cableStockQuantity} szt.`} />
          </View>
        </Section>
      ) : null}
      <Section title="Zasilanie">
        {!hasPower ? <Text style={styles.muted}>Brak specyfikacji prądowej.</Text> : null}
        <View style={styles.infoGrid}>
          <InfoRow icon="zap" label="Moc" value={power.watts != null ? `${numberLabel(power.watts)} W` : ''} />
          <InfoRow icon="activity" label="Prąd" value={power.amps != null ? `${numberLabel(power.amps)} A` : ''} />
          <InfoRow icon="battery-charging" label="Napięcie" value={hasPower && power.volts != null ? `${numberLabel(power.volts)} V` : ''} />
          <InfoRow icon="repeat" label="Typ zasilania" value={hasPower ? (power.phase === 'three_phase' ? '3-fazowe' : '1-fazowe') : ''} />
          <InfoRow icon="log-in" label="Wtyk zasilania (wejście)" value={connector(power.inputConnectorId)} />
          <InfoRow icon="log-out" label="Wtyk zasilania (wyjście)" value={connector(power.outputConnectorId)} />
          <InfoRow icon="file-text" label="Uwagi" value={power.notes} />
        </View>
      </Section>
    </>
  );
}

// MARK: Informacje zakupowe

export function PurchaseTab({ detail }: { detail: EquipmentDetailData }) {
  const warrantyValid = detail.warrantyUntil ? new Date(`${detail.warrantyUntil.slice(0, 10)}T23:59:59`) >= new Date() : false;
  const current = depreciatedValue(detail.purchasePrice, detail.purchaseDate, detail.depreciationRate);
  return (
    <>
      <Section title="Informacje zakupowe">
        <View style={styles.infoGrid}>
          <InfoRow icon="calendar" label="Data zakupu" value={dayLabel(detail.purchaseDate)} />
          <InfoRow
            icon="shield"
            label="Gwarancja do"
            value={dayLabel(detail.warrantyUntil) ? `${dayLabel(detail.warrantyUntil)}${warrantyValid ? '' : ' (wygasła)'}` : ''}
            color={warrantyValid ? tone('#4ade80') : tone('#f87171')}
          />
          <InfoRow icon="dollar-sign" label="Cena zakupu" value={moneyLabel(detail.purchasePrice)} />
          <InfoRow icon="repeat" label="Cena wynajmu za dzień" value={moneyLabel(detail.rentalPricePerDay)} />
          <InfoRow
            icon="trending-down"
            label="Stawka amortyzacji"
            value={detail.depreciationRate != null ? `${numberLabel(detail.depreciationRate)}% rocznie` : '10% rocznie (domyślnie)'}
          />
        </View>
      </Section>
      <Section title="Amortyzacja">
        {detail.purchasePrice != null && current != null ? (
          <View style={styles.infoGrid}>
            <InfoRow icon="dollar-sign" label="Cena zakupu" value={moneyLabel(detail.purchasePrice)} />
            <InfoRow icon="trending-down" label="Łączna amortyzacja" value={moneyLabel(detail.purchasePrice - current)} />
            <InfoRow icon="check-circle" label="Wartość bieżąca" value={moneyLabel(current)} color={colors.primary.gold} />
          </View>
        ) : (
          <Text style={styles.muted}>Podaj cenę i datę zakupu (w CRM albo na Macu), aby wyliczyć wartość bieżącą.</Text>
        )}
      </Section>
    </>
  );
}

// MARK: Skład zestawu

export function ComponentsTab({ detail, onOpenImage }: { detail: EquipmentDetailData; onOpenImage: (uri: string) => void }) {
  const groups = (['required', 'recommended', 'optional'] as const)
    .map((type) => ({ type, items: detail.compatible.filter((item) => item.type === type) }))
    .filter((group) => group.items.length > 0);
  return (
    <>
      <Section title="Skład zestawu">
        {detail.components.length === 0 ? <Text style={styles.muted}>Brak komponentów w składzie.</Text> : null}
        {detail.components.map((component) => (
          <View key={component.id} style={styles.card}>
            <View style={styles.row}>
              <Thumb uri={component.thumbnailUrl} onPress={component.thumbnailUrl ? () => onOpenImage(component.thumbnailUrl!) : undefined} />
              <View style={styles.flex}>
                <Text style={styles.cardTitle}>{component.name}</Text>
                <View style={styles.badges}>
                  {component.integral ? <Badge label="Integralny" color={tone('#60a5fa')} /> : null}
                  {component.optional ? <Badge label="Opcjonalny" color={tone('#4ade80')} /> : null}
                  {!component.included ? <Badge label="Poza zestawem" color={tone('#fb923c')} /> : null}
                </View>
              </View>
              <Text style={styles.quantity}>×{component.quantity}</Text>
            </View>
            {component.description ? <Text style={styles.bodyText}>{component.description}</Text> : null}
            {component.specs.map((spec) => (
              <Text key={spec.key} style={styles.muted}>{spec.key}: {spec.value}</Text>
            ))}
          </View>
        ))}
      </Section>
      <Section title="Elementy wymagane i powiązane">
        <Text style={styles.muted}>Sprzęt, zestawy i przewody wymagane, zalecane lub opcjonalne dla tego produktu.</Text>
        {groups.length === 0 ? <Text style={[styles.muted, styles.spaced]}>Brak powiązanych elementów.</Text> : null}
        {groups.map((group) => (
          <View key={group.type} style={styles.spaced}>
            <Badge label={`${COMPATIBILITY[group.type].label} (${group.items.length})`} color={tone(COMPATIBILITY[group.type].color)} />
            {alternatives(group.items).map(({ name, items }) => (
              <View key={`${group.type}-${name}`} style={name ? styles.alternatives : undefined}>
                {name ? <Text style={styles.cardTitle}>Grupa: {name} — wybierz jeden z elementów</Text> : null}
                {items.map((item) => <CompatibleRow key={item.id} item={item} onOpenImage={onOpenImage} />)}
              </View>
            ))}
          </View>
        ))}
      </Section>
    </>
  );
}

/** Pozycje bez grupy osobno, pozycje z tą samą grupą razem (alternatywy). */
function alternatives(items: WarehouseCompatible[]) {
  const out: { name: string; items: WarehouseCompatible[] }[] = [];
  for (const item of items) {
    const name = item.group.trim();
    const existing = name ? out.find((entry) => entry.name === name) : undefined;
    if (existing) existing.items.push(item);
    else out.push({ name, items: [item] });
  }
  return out;
}

function CompatibleRow({ item, onOpenImage }: { item: WarehouseCompatible; onOpenImage: (uri: string) => void }) {
  const kind = item.kind === 'kit' ? 'Zestaw' : item.kind === 'cable' ? 'Przewód' : [item.brand, item.model].filter(Boolean).join(' ');
  const details = [
    kind,
    item.lengthMeters != null ? `${numberLabel(item.lengthMeters)} m` : '',
    item.available != null ? `na stanie: ${item.available} ${item.unit}` : '',
  ].filter(Boolean);
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Thumb uri={item.thumbnailUrl} onPress={item.thumbnailUrl ? () => onOpenImage(item.thumbnailUrl!) : undefined} />
        <View style={styles.flex}>
          <Text style={styles.cardTitle}>{item.name}</Text>
          {details.length ? <Text style={styles.muted}>{details.join(' · ')}</Text> : null}
        </View>
        <View style={styles.quantityBox}>
          <Text style={styles.quantity}>×{item.quantity}</Text>
          <Text style={styles.muted}>{item.mode === 'fixed' ? 'łącznie' : 'na sztukę'}</Text>
        </View>
      </View>
      {item.kitItems.length ? <Text style={styles.muted}>Zawiera: {item.kitItems.join(', ')}</Text> : null}
      {item.notes ? <Text style={styles.bodyText}>{item.notes}</Text> : null}
    </View>
  );
}

// MARK: Jednostki

const UNIT_STATS: [string, string][] = [['available', 'Dostępne'], ['damaged', 'Uszkodzone'], ['in_service', 'Serwis'], ['retired', 'Wycofane']];

export function UnitsTab({ detail, onOpenImage }: { detail: EquipmentDetailData; onOpenImage: (uri: string) => void }) {
  const [opened, setOpened] = useState<WarehouseUnit | null>(null);
  if (detail.cable || detail.flags.simpleQuantity) {
    return (
      <Section title="Ilość na stanie (szt.)">
        <Text style={styles.bigNumber}>{detail.cableStockQuantity} szt.</Text>
        <Text style={styles.muted}>Ten sprzęt liczy się ilościowo — bez numerów poszczególnych sztuk.</Text>
      </Section>
    );
  }
  const count = (status: string) => detail.units.filter((unit) => unit.status === status).length;
  return (
    <Section title="Jednostki">
      <View style={styles.stats}>
        {UNIT_STATS.map(([status, label]) => (
          <View key={status} style={styles.stat}>
            <Text style={[styles.statValue, { color: tone(unitStatus(status).color) }]}>{count(status)}</Text>
            <Text style={styles.muted}>{label}</Text>
          </View>
        ))}
      </View>
      {detail.units.length === 0 ? <Empty icon="package" text="Brak jednostek" /> : null}
      {detail.units.map((unit) => {
        const status = unitStatus(unit.status);
        const dates = [
          unit.purchaseDate ? `Zakup: ${dayLabel(unit.purchaseDate)}` : '',
          unit.lastServiceDate ? `Serwis: ${dayLabel(unit.lastServiceDate)}` : '',
          unit.status === 'damaged' && unit.repairDate ? `Naprawa do: ${dayLabel(unit.repairDate)}` : '',
        ].filter(Boolean);
        return (
          <TouchableOpacity
            key={unit.id}
            style={styles.card}
            onPress={detail.flags.hideEvents ? undefined : () => setOpened(unit)}
            disabled={detail.flags.hideEvents}
            accessibilityRole="button"
          >
            <View style={styles.row}>
              <Thumb uri={unit.thumbnailUrl} onPress={unit.thumbnailUrl ? () => onOpenImage(unit.thumbnailUrl!) : undefined} />
              <View style={styles.flex}>
                <Text style={styles.cardTitle}>{unit.serial || 'Bez numeru seryjnego'}</Text>
                <Text style={styles.muted}>Lokalizacja: {unit.locationName || 'brak'}</Text>
                {dates.length ? <Text style={styles.muted}>{dates.join(' · ')}</Text> : null}
              </View>
              <Badge label={status.label} color={tone(status.color)} />
            </View>
            {unit.notes ? <Text style={styles.bodyText}>Notatki: {unit.notes}</Text> : null}
            {!detail.flags.hideEvents ? <Text style={styles.linkSmall}>Historia jednostki ›</Text> : null}
          </TouchableOpacity>
        );
      })}
      <UnitEventsSheet unit={opened} onClose={() => setOpened(null)} />
    </Section>
  );
}

/** Historia jednostki jak `UnitEventsModal` w CRM (tylko podgląd). Zdjęcia zdarzeń w podglądzie wewnątrz okna (okno nad oknem). */
function UnitEventsSheet({ unit, onClose }: { unit: WarehouseUnit | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [events, setEvents] = useState<WarehouseUnitEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const unitId = unit?.id ?? null;

  useEffect(() => {
    if (!unitId) return;
    let active = true;
    setEvents(null);
    setError(null);
    fetchUnitEvents(unitId)
      .then((list) => { if (active) setEvents(list); })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Nie udało się wczytać historii jednostki.'); });
    return () => { active = false; };
  }, [unitId]);

  return (
    <Modal visible={Boolean(unit)} animationType="slide" onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
      <View style={[styles.sheet, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.sheetHeader}>
          <View style={styles.flex}>
            <Text style={styles.sheetTitle} numberOfLines={1}>Historia jednostki</Text>
            <Text style={styles.muted} numberOfLines={1}>{unit?.serial || 'Bez numeru seryjnego'}</Text>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.iconButton} accessibilityLabel="Zamknij">
            <Feather name="x" size={24} color={colors.text.primary} />
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={styles.sheetBody}>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {!error && events == null ? <ActivityIndicator color={colors.primary.gold} style={styles.spaced} /> : null}
          {events && events.length === 0 ? <Empty icon="clock" text="Brak zdarzeń tej jednostki" /> : null}
          {(events ?? []).map((event) => {
            const type = unitEventType(event.type);
            const change = event.oldStatus || event.newStatus
              ? `${unitStatus(event.oldStatus).label} → ${unitStatus(event.newStatus).label}`
              : '';
            return (
              <View key={event.id} style={styles.card}>
                <View style={styles.row}>
                  <Badge label={type.label} color={tone(type.color)} />
                  <Text style={[styles.muted, styles.flex]} numberOfLines={1}>
                    {[dateTimeLabel(event.at), event.author].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                {event.description ? <Text style={styles.bodyText}>{event.description}</Text> : null}
                {change ? <Text style={styles.muted}>Status: {change}</Text> : null}
                {event.imageUrl ? (
                  <TouchableOpacity onPress={() => setPhoto(event.imageUrl)} accessibilityLabel="Powiększ zdjęcie zdarzenia">
                    <Image source={{ uri: event.imageUrl }} style={styles.eventImage} />
                  </TouchableOpacity>
                ) : null}
              </View>
            );
          })}
        </ScrollView>
      </View>
      <ImageGalleryViewer images={photo ? [{ uri: photo, title: 'Zdjęcie zdarzenia' }] : []} index={photo ? 0 : null} onClose={() => setPhoto(null)} />
    </Modal>
  );
}

// MARK: Galeria

export function GalleryTab({ detail, canManage, notice, onChanged }: {
  detail: EquipmentDetailData;
  canManage: boolean;
  /** Okno ładowania i komunikat ekranu (`useNotice`) — widoczne też w podglądzie zdjęć. */
  notice: ReturnType<typeof useNotice>;
  onChanged: () => Promise<void>;
}) {
  const { width } = useWindowDimensions();
  const [opened, setOpened] = useState<number | null>(null);
  const columns = width >= 700 ? 4 : 3;
  const tile = Math.floor((Math.min(width, 900) - spacing.md * 2 - (columns - 1) * 8) / columns);
  const images: ViewerImage[] = detail.images.map((image) => ({ uri: image.url, title: image.title || detail.name }));
  const busy = Boolean(notice.busy);

  /** Czynność z oknem ładowania; po sukcesie odświeża kartę. Zwraca `true` po sukcesie. */
  const run = async (label: string, action: () => Promise<void>, success?: string) => {
    const done = await notice.run(label, async () => {
      await action();
      await onChanged();
      return true;
    }, success);
    return done === true;
  };

  const addPhoto = async (source: 'camera' | 'library') => {
    const permission = source === 'camera'
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      notice.notify(source === 'camera' ? 'Zezwól aplikacji na dostęp do aparatu.' : 'Zezwól aplikacji na dostęp do zdjęć.', true);
      return;
    }
    const options: ImagePicker.ImagePickerOptions = {
      mediaTypes: ['images'],
      quality: 0.8,
      exif: false,
      allowsMultipleSelection: source === 'library',
      selectionLimit: source === 'library' ? 10 : 1,
      // iOS: JPEG zamiast HEIC (CRM w przeglądarce wyświetla zdjęcia galerii bez konwersji).
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    };
    const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    if (result.canceled || !result.assets?.length) return;
    const assets = result.assets;
    await run(
      assets.length > 1 ? `Przesyłanie ${assets.length} zdjęć…` : 'Przesyłanie zdjęcia…',
      async () => {
        for (const [index, asset] of assets.entries()) {
          const mimeType = asset.mimeType || 'image/jpeg';
          const extension = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
          // Nazwa z rozszerzeniem zgodnym z typem (np. `IMG_1234.HEIC` po zamianie na JPEG → `IMG_1234.jpg`).
          const base = (asset.fileName || '').replace(/\.[^.]+$/, '').trim() || `zdjecie-${Date.now()}-${index + 1}`;
          const name = `${base}.${extension}`;
          await uploadEquipmentPhoto(detail.id, { uri: asset.uri, name, mimeType });
        }
      },
      assets.length > 1 ? `Dodano ${assets.length} zdjęć` : 'Zdjęcie dodane',
    );
  };

  const choosePhoto = () => {
    Alert.alert('Dodaj zdjęcie', 'Wybierz źródło zdjęcia.', [
      { text: 'Zrób zdjęcie', onPress: () => void addPhoto('camera') },
      { text: 'Wybierz z galerii', onPress: () => void addPhoto('library') },
      { text: 'Anuluj', style: 'cancel' },
    ]);
  };

  const setPrimary = async (index: number) => {
    const image = detail.images[index];
    if (!image) return;
    // Zdjęcie główne trafia na początek galerii (jak w CRM) — podgląd przechodzi za nim.
    if (await run('Ustawianie zdjęcia głównego…', () => warehouseAction('imagePrimary', { id: image.id, equipmentId: detail.id }))) setOpened(0);
  };

  const removeImage = (index: number) => {
    const image = detail.images[index];
    if (!image) return;
    Alert.alert('Usuń zdjęcie', 'Czy na pewno chcesz usunąć to zdjęcie?', [
      { text: 'Anuluj', style: 'cancel' },
      {
        text: 'Usuń',
        style: 'destructive',
        onPress: () => {
          setOpened(null);
          afterModal(() => void run('Usuwanie zdjęcia…', () => warehouseAction('imageDelete', { id: image.id, equipmentId: detail.id }), 'Zdjęcie usunięte'));
        },
      },
    ]);
  };

  return (
    <Section
      title="Galeria zdjęć"
      action={canManage ? (
        <TouchableOpacity style={styles.smallButton} onPress={choosePhoto} disabled={busy} accessibilityRole="button">
          <Feather name="camera" size={14} color={colors.primary.gold} />
          <Text style={styles.smallButtonText}>Dodaj zdjęcie</Text>
        </TouchableOpacity>
      ) : null}
    >
      {detail.images.length === 0 ? <Empty icon="image" text="Brak zdjęć" /> : null}
      <View style={styles.grid}>
        {detail.images.map((image, index) => (
          <TouchableOpacity key={image.id} onPress={() => setOpened(index)} style={{ width: tile, height: tile }} accessibilityLabel={`Zdjęcie ${index + 1}`}>
            <Image source={{ uri: image.url }} style={styles.tileImage} />
            {image.primary ? (
              <View style={styles.primaryBadge}>
                <Feather name="star" size={10} color={colors.background.primary} />
                <Text style={styles.primaryText}>Główne</Text>
              </View>
            ) : null}
          </TouchableOpacity>
        ))}
      </View>
      <ImageGalleryViewer
        images={images}
        index={opened}
        onClose={() => setOpened(null)}
        onIndexChange={setOpened}
        overlay={notice.overlay}
        footer={canManage ? (index) => {
          const image = detail.images[index];
          if (!image) return null;
          return (
            <>
              {!image.primary ? (
                <TouchableOpacity style={styles.viewerButton} onPress={() => void setPrimary(index)} disabled={busy}>
                  <Feather name="star" size={15} color={colors.primary.gold} />
                  <Text style={styles.viewerButtonText}>Ustaw jako główne</Text>
                </TouchableOpacity>
              ) : (
                <View style={styles.viewerButton}>
                  <Feather name="star" size={15} color="rgba(255, 255, 255, 0.6)" />
                  <Text style={[styles.viewerButtonText, { color: 'rgba(255, 255, 255, 0.6)' }]}>Zdjęcie główne</Text>
                </View>
              )}
              <TouchableOpacity style={styles.viewerButton} onPress={() => removeImage(index)} disabled={busy}>
                <Feather name="trash-2" size={15} color="#f87171" />
                <Text style={[styles.viewerButtonText, { color: '#f87171' }]}>Usuń</Text>
              </TouchableOpacity>
            </>
          );
        } : undefined}
      />
    </Section>
  );
}

// MARK: Pliki

export function FilesTab({ detail, onOpenImage }: { detail: EquipmentDetailData; onOpenImage: (uri: string) => void }) {
  const insets = useSafeAreaInsets();
  const [preview, setPreview] = useState<WarehouseFile | null>(null);
  const open = (file: WarehouseFile) => {
    if (!file.url) {
      Alert.alert('Brak pliku', 'Ten plik nie ma adresu do otwarcia.');
      return;
    }
    if (file.mime.startsWith('image/')) {
      onOpenImage(file.url);
      return;
    }
    // Android nie wyświetla PDF w WebView — systemowa przeglądarka plików.
    if (Platform.OS === 'android') {
      void Linking.openURL(file.url);
      return;
    }
    setPreview(file);
  };
  return (
    <Section title="Pliki">
      {detail.files.length === 0 ? <Empty icon="file" text="Brak plików" /> : null}
      {detail.files.map((file) => (
        <TouchableOpacity key={file.id} style={[styles.card, styles.row]} onPress={() => open(file)} accessibilityRole="button">
          <Feather name={file.mime.startsWith('image/') ? 'image' : file.mime === 'application/pdf' ? 'file-text' : 'file'} size={20} color={colors.primary.gold} />
          <View style={styles.flex}>
            <Text style={styles.cardTitle} numberOfLines={2}>{file.name || 'Plik bez nazwy'}</Text>
            <Text style={styles.muted}>{[fileSizeLabel(file.size), dateTimeLabel(file.createdAt)].filter(Boolean).join(' · ')}</Text>
          </View>
          <Feather name="eye" size={16} color={colors.text.tertiary} />
        </TouchableOpacity>
      ))}
      <Modal visible={Boolean(preview)} animationType="slide" onRequestClose={() => setPreview(null)} supportedOrientations={['portrait', 'landscape']}>
        <View style={[styles.sheet, { paddingTop: insets.top }]}>
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, styles.flex]} numberOfLines={1}>{preview?.name}</Text>
            <TouchableOpacity onPress={() => setPreview(null)} style={styles.iconButton} accessibilityLabel="Zamknij podgląd">
              <Feather name="x" size={24} color={colors.text.primary} />
            </TouchableOpacity>
          </View>
          {preview ? <WebView source={{ uri: preview.url }} style={styles.flex} startInLoadingState /> : null}
        </View>
      </Modal>
    </Section>
  );
}

// MARK: Wizualizacja

/** Katalog wizualizatora (odczyt) — jak zakładka „Wizualizacja” w CRM i na Macu (`visualProfile.ts`). */
export function VisualTab({ detail }: { detail: EquipmentDetailData }) {
  const visual = detail.visual ?? null;
  if (!visual) {
    return (
      <Section title="Wizualizacja">
        <Empty icon="box" text="Ten sprzęt nie jest jeszcze w katalogu wizualizatora" />
        <Text style={styles.muted}>Wpis dodaje się na karcie sprzętu w CRM albo na Macu.</Text>
      </Section>
    );
  }
  const dimension = (axis: VisualAxis) => {
    const value = detail.dimensions?.[axis];
    return value != null && value > 0 ? `${numberLabel(value)} cm` : 'brak na karcie';
  };
  const changed = [dateTimeLabel(visual.updatedAt), visual.updatedBy].filter(Boolean).join(' · ');
  return (
    <Section title="Wizualizacja">
      <View style={styles.infoGrid}>
        <InfoRow icon="box" label="Czym jest" value={visualKindLabel(visual.kind)} />
        {VISUAL_AXIS_ROLES.map((role) => (
          <InfoRow
            key={role.key}
            icon="maximize-2"
            label={`${role.label} (${role.hint})`}
            value={`${dimension(visual.axes[role.key])} — „${visualDimensionLabel(visual.axes[role.key])}” z karty`}
          />
        ))}
        {visual.kind === 'fixture' ? (
          <>
            <InfoRow icon="sun" label="Bryła" value={visualFixtureTypeLabel(visual.fixtureType)} />
            <InfoRow icon="anchor" label="Mocowanie" value={visualFixtureMountLabel(visual.fixtureMount)} />
            <InfoRow icon="aperture" label="Komórki i kąt" value={visualLightText(visual) || 'z bryły, kąt nieznany'} />
            <InfoRow icon="sliders" label="Typ w Capture" value={visualCaptureText(visual) || 'niewskazany'} />
          </>
        ) : null}
        {visual.kind === 'speaker' ? (
          <>
            <InfoRow icon="speaker" label="Model w MAPP 3D" value={visualMappText(visual)} />
            <InfoRow
              icon="grid"
              label="Grona w MAPP 3D"
              value={visual.mappModel ? (visual.mappArrayFrame ? `rama ${visual.mappArrayFrame}` : 'bez gron') : ''}
            />
            <InfoRow icon="layers" label="Ustawienie" value={visualSpeakerStackLabel(visual.speakerStack)} />
            <InfoRow icon="radio" label="Kąt pokrycia" value={visualCoverageText(visual)} />
          </>
        ) : null}
        <InfoRow icon="file-text" label="Notatka" value={visual.notes} />
      </View>
      {changed ? <Text style={styles.muted}>Ostatnia zmiana: {changed}</Text> : null}
    </Section>
  );
}

// MARK: Historia

/** Wartość w historii: kategoria po nazwie, specyfikacja prądowa w skrócie, pozostałe bez zmian. */
function historyValue(field: string, value: string, names: WarehouseNames | null): string {
  if (!value) return '—';
  if (field === 'warehouse_category_id') return names?.categories.get(value)?.name ?? value;
  if (field === 'power_specs') {
    try {
      const specs = JSON.parse(value) as Record<string, unknown>;
      const parts = [
        specs.power_watts != null ? `${specs.power_watts} W` : '',
        specs.current_amps != null ? `${specs.current_amps} A` : '',
        specs.voltage_volts != null ? `${specs.voltage_volts} V` : '',
        specs.power_phase === 'three_phase' ? '3-fazowe' : specs.power_phase ? '1-fazowe' : '',
      ].filter(Boolean);
      return parts.length ? parts.join(' · ') : 'brak danych';
    } catch {
      return value;
    }
  }
  return value;
}

export function HistoryTab({ detail, names }: { detail: EquipmentDetailData; names: WarehouseNames | null }) {
  return (
    <Section title="Historia zmian">
      {detail.history.length === 0 ? <Empty icon="clock" text="Brak historii zmian" /> : null}
      {detail.history.map((entry) => (
        <View key={entry.id} style={styles.card}>
          <View style={styles.row}>
            <Text style={[styles.cardTitle, styles.flex]}>{historyField(entry.field)}</Text>
            {entry.type === 'create' ? <Badge label="Utworzono" color={tone('#4ade80')} /> : null}
          </View>
          <Text style={styles.muted}>{[dateTimeLabel(entry.at), entry.author].filter(Boolean).join(' · ')}</Text>
          <View style={styles.change}>
            <View style={styles.flex}>
              <Text style={styles.muted}>Było:</Text>
              <Text style={styles.bodyText} numberOfLines={4}>{historyValue(entry.field, entry.oldValue, names)}</Text>
            </View>
            <Feather name="arrow-right" size={14} color={colors.text.tertiary} />
            <View style={styles.flex}>
              <Text style={styles.muted}>Jest:</Text>
              <Text style={styles.bodyText} numberOfLines={4}>{historyValue(entry.field, entry.newValue, names)}</Text>
            </View>
          </View>
        </View>
      ))}
    </Section>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  spaced: { marginTop: spacing.sm },
  section: { padding: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border.default, gap: spacing.sm },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  sectionTitle: {
    fontFamily: 'MBFAtom', fontSize: 13, fontWeight: '400', color: colors.primary.gold, textTransform: 'uppercase', letterSpacing: 0.5,
  },
  infoGrid: { gap: 8 },
  infoRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  infoLabel: { fontSize: 12, color: colors.text.tertiary, width: 120 },
  infoValue: { flex: 1, fontSize: 13, color: colors.text.primary, fontWeight: '500' },
  bodyText: { fontSize: 13, color: colors.text.secondary, lineHeight: 20 },
  muted: { fontSize: 12, color: colors.text.tertiary },
  error: { fontSize: 13, color: colors.status.error },
  hero: { alignItems: 'center', paddingVertical: spacing.md, backgroundColor: colors.background.secondary },
  heroImage: { width: '90%', height: 240, borderRadius: borderRadius.lg },
  zoomHint: {
    position: 'absolute', right: spacing.md, bottom: spacing.md, flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 8, paddingVertical: 4, borderRadius: borderRadius.md, backgroundColor: 'rgba(0,0,0,0.55)',
  },
  zoomHintText: { color: '#ffffff', fontSize: 11 },
  preCheck: { padding: spacing.md, borderRadius: 10, backgroundColor: 'rgba(245, 158, 11, 0.12)', gap: 6 },
  preCheckTitle: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.text.primary },
  link: {
    flexDirection: 'row', alignItems: 'center', padding: spacing.md, gap: 8, borderBottomWidth: 1, borderBottomColor: colors.border.default,
  },
  linkText: { fontSize: 14, color: colors.primary.gold, fontWeight: '600' },
  linkSmall: { fontSize: 12, color: colors.primary.gold },
  card: {
    padding: spacing.sm, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.border.default,
    backgroundColor: colors.background.secondary, gap: 6,
  },
  cardTitle: { fontSize: 14, color: colors.text.primary, fontWeight: '600' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, borderWidth: 1 },
  badgeText: { fontSize: 11, fontWeight: '600' },
  thumb: {
    borderRadius: borderRadius.md, backgroundColor: colors.background.tertiary, alignItems: 'center', justifyContent: 'center',
  },
  quantity: { fontSize: 18, color: colors.primary.gold, fontWeight: '300' },
  quantityBox: { alignItems: 'flex-end' },
  alternatives: {
    marginTop: spacing.sm, padding: spacing.sm, borderRadius: borderRadius.md, borderWidth: 1, borderStyle: 'dashed',
    borderColor: colors.border.hover, gap: spacing.sm,
  },
  stats: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  stat: { alignItems: 'center', flex: 1 },
  statValue: { fontSize: 22, fontWeight: '600' },
  bigNumber: { fontSize: 28, color: colors.primary.gold, fontWeight: '300' },
  empty: { alignItems: 'center', gap: 8, paddingVertical: spacing.lg },
  emptyText: { fontSize: 13, color: colors.text.secondary },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tileImage: { width: '100%', height: '100%', borderRadius: borderRadius.md, backgroundColor: colors.background.tertiary },
  primaryBadge: {
    position: 'absolute', left: 6, top: 6, flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 2,
    borderRadius: 10, backgroundColor: colors.primary.gold,
  },
  primaryText: { fontSize: 10, fontWeight: '700', color: colors.background.primary },
  smallButton: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: borderRadius.md,
    borderWidth: 1, borderColor: colors.border.hover,
  },
  smallButtonText: { fontSize: 12, color: colors.primary.gold, fontWeight: '600' },
  viewerButton: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: borderRadius.md,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  viewerButtonText: { fontSize: 13, color: colors.primary.gold, fontWeight: '600' },
  sheet: { flex: 1, backgroundColor: colors.background.primary },
  sheetHeader: {
    height: 60, flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.md, gap: spacing.sm,
    backgroundColor: colors.background.secondary, borderBottomWidth: 1, borderBottomColor: colors.border.default,
  },
  sheetTitle: { fontFamily: 'MBFAtom', textTransform: 'uppercase', fontSize: 14, color: colors.text.primary, fontWeight: '400' },
  sheetBody: { padding: spacing.md, gap: spacing.sm },
  iconButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  change: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  eventImage: { width: '100%', height: 180, borderRadius: borderRadius.md, backgroundColor: colors.background.tertiary },
});
