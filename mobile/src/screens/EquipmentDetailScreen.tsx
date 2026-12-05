import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';

import ImageGalleryViewer, { type ViewerImage } from '../components/ImageViewer/ImageGalleryViewer';
import {
  ComponentsTab, DetailsTab, FilesTab, GalleryTab, HistoryTab, InfoRow, PurchaseTab, Section, TechnicalTab, UnitsTab, VisualTab, equipmentTabs,
  type EquipmentTabId,
} from '../components/Equipment/EquipmentDetailTabs';
import { Chip, useNotice } from '../components/Inquiries/InquiryKit';
import { useAuth } from '../contexts/AuthContext';
import { canManage } from '../lib/permissions';
import { supabase } from '../lib/supabase';
import { fetchEquipmentDetail, fetchWarehouseNames, type EquipmentDetailData, type WarehouseNames } from '../lib/warehouseApi';
import { borderRadius, colors, spacing } from '../theme';

/*
 * Karta sprzętu jak `/crm/equipment/[id]` i karta w Magazynie na Macu: zakładki Podstawowe, Parametry techniczne, Informacje
 * zakupowe, Skład zestawu, Jednostki, Galeria, Pliki, Historia (dane z `/bridge/native/v1/warehouse?op=detail` — ten sam kształt
 * co na Macu). Zdjęcia otwierają się na całym ekranie z powiększaniem i przewijaniem galerii. Zestaw (`equipment_kits`) — karta
 * z opisem i składem zestawu.
 */

interface Props {
  equipmentId: string;
  isKit?: boolean;
  onBack: () => void;
}

type Viewer = { images: ViewerImage[]; index: number };

export default function EquipmentDetailScreen({ equipmentId, isKit, onBack }: Props) {
  return isKit
    ? <KitDetail kitId={equipmentId} onBack={onBack} />
    : <ItemDetail equipmentId={equipmentId} onBack={onBack} />;
}

// MARK: Sprzęt

function ItemDetail({ equipmentId, onBack }: { equipmentId: string; onBack: () => void }) {
  const { employee } = useAuth();
  const manage = canManage(employee, 'equipment');
  const notice = useNotice();
  const [detail, setDetail] = useState<EquipmentDetailData | null>(null);
  const [names, setNames] = useState<WarehouseNames | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<EquipmentTabId>('details');
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const { notify } = notice;

  /** `initial` — pełny ekran ładowania, `refresh` — przeciągnięcie w dół, `silent` — po zmianie w galerii (okno ładowania już jest). */
  const load = useCallback(async (mode: 'initial' | 'refresh' | 'silent') => {
    if (mode === 'initial') setLoading(true);
    if (mode === 'refresh') setRefreshing(true);
    try {
      const [next, dictionary] = await Promise.all([fetchEquipmentDetail(equipmentId), fetchWarehouseNames().catch(() => null)]);
      setDetail(next);
      if (dictionary) setNames(dictionary);
      setError(null);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Nie udało się wczytać karty sprzętu.';
      if (mode === 'initial') setError(message);
      else if (mode === 'refresh') notify(message, true);
      else throw cause;
    } finally {
      if (mode === 'initial') setLoading(false);
      if (mode === 'refresh') setRefreshing(false);
    }
    // `notify` ustawia tylko stan komunikatu — bez wpływu na wczytywanie.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [equipmentId]);

  useEffect(() => {
    setDetail(null);
    setTab('details');
    void load('initial');
  }, [load]);

  if (loading && !detail) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.primary.gold} />
      </View>
    );
  }

  if (!detail) {
    return (
      <View style={styles.center}>
        <Feather name="alert-circle" size={48} color={colors.text.tertiary} />
        <Text style={styles.errorText}>{error || 'Nie znaleziono sprzętu'}</Text>
        <View style={styles.row}>
          <TouchableOpacity style={styles.button} onPress={onBack}>
            <Text style={styles.buttonText}>Wróć</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.button} onPress={() => void load('initial')}>
            <Text style={styles.buttonText}>Spróbuj ponownie</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const tabs = equipmentTabs(detail);
  const active = tabs.some((item) => item.id === tab) ? tab : 'details';
  const simpleStock = Boolean(detail.cable) || detail.flags.simpleQuantity;
  const available = detail.units.filter((unit) => unit.status === 'available').length;
  const subtitle = [detail.brand, detail.model].filter(Boolean).join(' ');

  /** Zdjęcie z galerii — cała galeria od tego zdjęcia; inne (miniatura spoza galerii, jednostka, plik) — samo zdjęcie. */
  const openImage = (uri: string) => {
    const index = detail.images.findIndex((image) => image.url === uri);
    if (index >= 0) setViewer({ images: detail.images.map((image) => ({ uri: image.url, title: image.title || detail.name })), index });
    else setViewer({ images: [{ uri, title: detail.name }], index: 0 });
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.headerBack} accessibilityLabel="Wróć">
          <Feather name="arrow-left" size={22} color={colors.text.primary} />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={detail.thumbnailUrl ? () => openImage(detail.thumbnailUrl!) : undefined}
          disabled={!detail.thumbnailUrl}
          accessibilityLabel="Powiększ zdjęcie"
        >
          {detail.thumbnailUrl ? (
            <Image source={{ uri: detail.thumbnailUrl }} style={styles.headerThumb} />
          ) : (
            <View style={[styles.headerThumb, styles.thumbEmpty]}>
              <Feather name="package" size={18} color={colors.text.tertiary} />
            </View>
          )}
        </TouchableOpacity>
        <View style={styles.headerInfo}>
          <Text style={styles.headerTitle} numberOfLines={2}>{detail.name}</Text>
          {subtitle ? <Text style={styles.headerSubtitle} numberOfLines={1}>{subtitle}</Text> : null}
          {!detail.active ? <Text style={styles.inactive}>NIEAKTYWNY</Text> : null}
        </View>
        <View style={styles.availBadge}>
          <Text style={styles.availBadgeText}>
            {simpleStock ? `${detail.cableStockQuantity} szt.` : `${available}/${detail.units.length}`}
          </Text>
        </View>
      </View>

      <View style={styles.tabBar}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
          {tabs.map((item) => (
            <Chip key={item.id} label={item.label} active={active === item.id} onPress={() => setTab(item.id)} />
          ))}
        </ScrollView>
      </View>

      <ScrollView
        style={styles.flex}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load('refresh')} tintColor={colors.primary.gold} />}
      >
        {active === 'details' ? <DetailsTab detail={detail} names={names} onOpenImage={openImage} /> : null}
        {active === 'technical' ? <TechnicalTab detail={detail} names={names} /> : null}
        {active === 'purchase' ? <PurchaseTab detail={detail} /> : null}
        {active === 'components' ? <ComponentsTab detail={detail} onOpenImage={openImage} /> : null}
        {active === 'units' ? <UnitsTab detail={detail} onOpenImage={openImage} /> : null}
        {active === 'gallery' ? (
          <GalleryTab detail={detail} canManage={manage} notice={notice} onChanged={() => load('silent')} />
        ) : null}
        {active === 'files' ? <FilesTab detail={detail} onOpenImage={openImage} /> : null}
        {active === 'visual' ? <VisualTab detail={detail} /> : null}
        {active === 'history' ? <HistoryTab detail={detail} names={names} /> : null}
        <View style={styles.bottom} />
      </ScrollView>

      <ImageGalleryViewer
        images={viewer?.images ?? []}
        index={viewer ? viewer.index : null}
        onClose={() => setViewer(null)}
        onIndexChange={(index) => setViewer((current) => (current ? { ...current, index } : current))}
      />
      {notice.overlay}
    </View>
  );
}

// MARK: Zestaw

type KitData = {
  id: string;
  name: string;
  description: string;
  thumbnailUrl: string | null;
  categoryName: string;
  active: boolean;
  items: { id: string; name: string; model: string; notes: string; quantity: number; thumbnailUrl: string | null }[];
};

function KitDetail({ kitId, onBack }: { kitId: string; onBack: () => void }) {
  const [kit, setKit] = useState<KitData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [viewer, setViewer] = useState<Viewer | null>(null);

  const load = useCallback(async (refresh: boolean) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    try {
      const [{ data, error: kitError }, { data: rows, error: itemsError }] = await Promise.all([
        supabase.from('equipment_kits')
          .select('id, name, description, thumbnail_url, is_active, warehouse_categories ( name )')
          .eq('id', kitId)
          .maybeSingle(),
        // Pozycja zestawu to sprzęt albo przewód (`cable_id`) — kolejność jak w CRM (`order_index`).
        supabase.from('equipment_kit_items')
          .select('id, quantity, notes, order_index, equipment_items ( name, model, thumbnail_url ), cables ( name, length_meters, thumbnail_url )')
          .eq('kit_id', kitId)
          .order('order_index', { ascending: true }),
      ]);
      if (kitError) throw kitError;
      if (itemsError) throw itemsError;
      if (!data) {
        setKit(null);
        setError('Nie znaleziono zestawu');
        return;
      }
      const row = data as unknown as {
        id: string; name: string | null; description: string | null; thumbnail_url: string | null; is_active: boolean | null;
        warehouse_categories: { name: string | null } | { name: string | null }[] | null;
      };
      const category = Array.isArray(row.warehouse_categories) ? row.warehouse_categories[0] : row.warehouse_categories;
      type ItemRow = {
        id: string;
        quantity: number | null;
        notes: string | null;
        equipment_items: { name: string | null; model: string | null; thumbnail_url: string | null } | null;
        cables: { name: string | null; length_meters: number | null; thumbnail_url: string | null } | null;
      };
      setKit({
        id: row.id,
        name: row.name || 'Zestaw',
        description: row.description || '',
        thumbnailUrl: row.thumbnail_url || null,
        categoryName: category?.name || '',
        active: row.is_active !== false,
        items: ((rows ?? []) as unknown as ItemRow[]).map((item) => ({
          id: item.id,
          name: item.equipment_items?.name || item.cables?.name || 'Nieznany',
          model: item.equipment_items
            ? item.equipment_items.model || ''
            : item.cables ? ['Przewód', item.cables.length_meters != null ? `${item.cables.length_meters} m` : ''].filter(Boolean).join(' · ') : '',
          notes: item.notes || '',
          quantity: item.quantity || 1,
          thumbnailUrl: item.equipment_items?.thumbnail_url || item.cables?.thumbnail_url || null,
        })),
      });
      setError(null);
    } catch (cause) {
      setError((cause as { message?: string })?.message || 'Nie udało się wczytać zestawu.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [kitId]);

  useEffect(() => {
    void load(false);
  }, [load]);

  if (loading && !kit) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.primary.gold} />
      </View>
    );
  }

  if (!kit) {
    return (
      <View style={styles.center}>
        <Feather name="alert-circle" size={48} color={colors.text.tertiary} />
        <Text style={styles.errorText}>{error || 'Nie znaleziono zestawu'}</Text>
        <View style={styles.row}>
          <TouchableOpacity style={styles.button} onPress={onBack}>
            <Text style={styles.buttonText}>Wróć</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.button} onPress={() => void load(false)}>
            <Text style={styles.buttonText}>Spróbuj ponownie</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const open = (uri: string, title: string) => setViewer({ images: [{ uri, title }], index: 0 });

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.headerBack} accessibilityLabel="Wróć">
          <Feather name="arrow-left" size={22} color={colors.text.primary} />
        </TouchableOpacity>
        <View style={styles.headerInfo}>
          <Text style={styles.headerTitle} numberOfLines={2}>{kit.name}</Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>Zestaw</Text>
          {!kit.active ? <Text style={styles.inactive}>NIEAKTYWNY</Text> : null}
        </View>
      </View>
      <ScrollView
        style={styles.flex}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.primary.gold} />}
      >
        {kit.thumbnailUrl ? (
          <TouchableOpacity style={styles.hero} onPress={() => open(kit.thumbnailUrl!, kit.name)} accessibilityLabel="Powiększ zdjęcie">
            <Image source={{ uri: kit.thumbnailUrl }} style={styles.heroImage} resizeMode="contain" />
            <View style={styles.zoomHint}>
              <Feather name="maximize-2" size={13} color="#ffffff" />
              <Text style={styles.zoomHintText}>Powiększ</Text>
            </View>
          </TouchableOpacity>
        ) : null}
        <Section title="Informacje">
          <View style={styles.infoGrid}>
            <InfoRow icon="folder" label="Kategoria" value={kit.categoryName} />
            <InfoRow icon="layers" label="Pozycje" value={`${kit.items.length}`} />
          </View>
        </Section>
        {kit.description ? (
          <Section title="Opis">
            <Text style={styles.bodyText}>{kit.description}</Text>
          </Section>
        ) : null}
        <Section title="Składniki zestawu">
          {kit.items.length === 0 ? <Text style={styles.muted}>Zestaw nie ma jeszcze pozycji.</Text> : null}
          {kit.items.map((item) => (
            <View key={item.id} style={styles.kitRow}>
              <TouchableOpacity
                onPress={item.thumbnailUrl ? () => open(item.thumbnailUrl!, item.name) : undefined}
                disabled={!item.thumbnailUrl}
                accessibilityLabel="Powiększ zdjęcie"
              >
                {item.thumbnailUrl ? (
                  <Image source={{ uri: item.thumbnailUrl }} style={styles.kitThumb} />
                ) : (
                  <View style={[styles.kitThumb, styles.thumbEmpty]}>
                    <Feather name="package" size={16} color={colors.text.tertiary} />
                  </View>
                )}
              </TouchableOpacity>
              <View style={styles.flex}>
                <Text style={styles.kitName}>{item.name}</Text>
                {item.model ? <Text style={styles.muted}>{item.model}</Text> : null}
                {item.notes ? <Text style={styles.muted}>{item.notes}</Text> : null}
              </View>
              <Text style={styles.kitQuantity}>×{item.quantity}</Text>
            </View>
          ))}
        </Section>
        <View style={styles.bottom} />
      </ScrollView>
      <ImageGalleryViewer
        images={viewer?.images ?? []}
        index={viewer ? viewer.index : null}
        onClose={() => setViewer(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background.primary },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  center: {
    flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background.primary, gap: spacing.md,
    padding: spacing.lg,
  },
  errorText: { fontSize: 15, color: colors.text.secondary, textAlign: 'center' },
  button: { paddingHorizontal: 16, paddingVertical: 8, backgroundColor: colors.background.secondary, borderRadius: 8 },
  buttonText: { color: colors.primary.gold, fontWeight: '600', fontSize: 14 },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: spacing.md, paddingVertical: 12,
    backgroundColor: colors.background.secondary, borderBottomWidth: 1, borderBottomColor: colors.border.default,
  },
  headerBack: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  headerThumb: { width: 44, height: 44, borderRadius: borderRadius.md, backgroundColor: colors.background.tertiary },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center' },
  headerInfo: { flex: 1 },
  headerTitle: { fontFamily: 'MBFAtom', textTransform: 'uppercase', fontSize: 16, fontWeight: '400', color: colors.text.primary },
  headerSubtitle: { fontSize: 12, color: colors.text.secondary, marginTop: 1 },
  inactive: { fontSize: 10, fontWeight: '700', color: colors.text.tertiary, marginTop: 2 },
  availBadge: { backgroundColor: colors.status.success + '20', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10 },
  availBadgeText: { fontSize: 12, fontWeight: '700', color: colors.status.success },
  tabBar: { borderBottomWidth: 1, borderBottomColor: colors.border.default, backgroundColor: colors.background.secondary },
  tabs: { gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  bottom: { height: 40 },
  hero: { alignItems: 'center', paddingVertical: spacing.md, backgroundColor: colors.background.secondary },
  heroImage: { width: '90%', height: 240, borderRadius: borderRadius.lg },
  zoomHint: {
    position: 'absolute', right: spacing.md, bottom: spacing.md, flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 8, paddingVertical: 4, borderRadius: borderRadius.md, backgroundColor: 'rgba(0,0,0,0.55)',
  },
  zoomHintText: { color: '#ffffff', fontSize: 11 },
  infoGrid: { gap: 8 },
  bodyText: { fontSize: 13, color: colors.text.secondary, lineHeight: 20 },
  muted: { fontSize: 12, color: colors.text.tertiary },
  kitRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 6 },
  kitThumb: { width: 40, height: 40, borderRadius: borderRadius.md, backgroundColor: colors.background.tertiary },
  kitName: { fontSize: 13, color: colors.text.primary, fontWeight: '500' },
  kitQuantity: { fontSize: 14, fontWeight: '600', color: colors.primary.gold },
});
