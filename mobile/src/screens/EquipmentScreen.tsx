import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  TextInput,
  Image,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors, spacing } from '../theme';
import { supabase } from '../lib/supabase';
import SidePanel, { PanelIcon, PanelRow, PanelSection } from '../components/SidePanel';

/*
 * Lista sprzętu z magazynu. Filtry jak panel po lewej w Magazynie na Macu: przycisk obok wyszukiwarki otwiera panel
 * (`SidePanel`) — Wszystko / Tylko sprzęt / Tylko zestawy, drzewo kategorii z liczbą pozycji (kategoria obejmuje swoje
 * podkategorie, puste pominięte, gałęzie zwijane) i „Bez kategorii”. Wybrany filtr widać nad listą (× — wyczyść).
 * Zamiast poziomego paska kategorii, który po wczytaniu listy był ucinany.
 */

interface WarehouseCategory {
  id: string;
  name: string;
  icon: string | null;
  color: string | null;
  level: number;
  parent_id: string | null;
}

export interface EquipmentListItem {
  id: string;
  name: string;
  brand: string | null;
  model: string | null;
  thumbnail_url: string | null;
  warehouse_category_id: string | null;
  category_name?: string;
  category_color?: string;
  is_kit?: boolean;
  unit_count: number;
  available_count: number;
}

interface Props {
  onItemPress?: (item: EquipmentListItem) => void;
  /** Zmiana — ciche odświeżenie listy (powrót z karty sprzętu, filtry i przewinięcie zostają). */
  refreshKey?: number;
}

/** Zakres listy jak na Macu: wszystko, tylko sprzęt, tylko zestawy, bez kategorii albo kategoria z podkategoriami. */
type Scope = 'all' | 'equipment' | 'kits' | 'none' | `cat:${string}`;

type CategoryNode = { category: WarehouseCategory; depth: number; count: number; children: CategoryNode[] };

type FeatherName = React.ComponentProps<typeof Feather>['name'];

const ICON_MAP: Record<string, FeatherName> = {
  'volume-2': 'volume-2',
  lightbulb: 'sun',
  video: 'video',
  layers: 'layers',
  sparkles: 'zap',
  package: 'package',
  wrench: 'tool',
  warehouse: 'home',
};

/** „1 element”, „2 elementy”, „5 elementów”, „22 elementy”. */
export function elementsLabel(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (count === 1) return '1 element';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} elementy`;
  return `${count} elementów`;
}

/** Drzewo kategorii z liczbą pozycji (łącznie z podkategoriami); puste gałęzie pominięte (poza wybraną). */
export function buildCategoryTree(categories: WarehouseCategory[], items: Pick<EquipmentListItem, 'warehouse_category_id'>[], keep: string | null): CategoryNode[] {
  const known = new Set(categories.map((category) => category.id));
  const direct = new Map<string, number>();
  items.forEach((item) => {
    if (item.warehouse_category_id) direct.set(item.warehouse_category_id, (direct.get(item.warehouse_category_id) || 0) + 1);
  });
  const children = new Map<string, WarehouseCategory[]>();
  categories.forEach((category) => {
    const parent = category.parent_id && known.has(category.parent_id) && category.parent_id !== category.id ? category.parent_id : '';
    children.set(parent, [...(children.get(parent) || []), category]);
  });
  const build = (category: WarehouseCategory, depth: number, seen: Set<string>): CategoryNode | null => {
    if (seen.has(category.id) || depth > 12) return null;
    const path = new Set(seen).add(category.id);
    const nested = (children.get(category.id) || [])
      .map((child) => build(child, depth + 1, path))
      .filter((node): node is CategoryNode => node !== null);
    const count = (direct.get(category.id) || 0) + nested.reduce((sum, node) => sum + node.count, 0);
    if (count === 0 && category.id !== keep && !nested.length) return null;
    return { category, depth, count, children: nested };
  };
  return (children.get('') || [])
    .map((category) => build(category, 0, new Set()))
    .filter((node): node is CategoryNode => node !== null);
}

/** Kategoria z wszystkimi podkategoriami (dowolnej głębokości). */
export function categoryBranch(categories: Pick<WarehouseCategory, 'id' | 'parent_id'>[], id: string): Set<string> {
  const result = new Set([id]);
  const queue = [id];
  while (queue.length) {
    const current = queue.pop() as string;
    categories.forEach((category) => {
      if (category.parent_id === current && !result.has(category.id)) {
        result.add(category.id);
        queue.push(category.id);
      }
    });
  }
  return result;
}

export default function EquipmentScreen({ onItemPress, refreshKey = 0 }: Props) {
  const [items, setItems] = useState<EquipmentListItem[]>([]);
  const [categories, setCategories] = useState<WarehouseCategory[]>([]);
  const [scope, setScope] = useState<Scope>('all');
  const [panelOpen, setPanelOpen] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  /** `load` — pierwsze wczytanie, `refresh` — pociągnięcie listy, `silent` — po powrocie z karty sprzętu. */
  const fetchData = useCallback(async (mode: 'load' | 'refresh' | 'silent' = 'load') => {
    if (mode === 'refresh') setRefreshing(true);
    else if (mode === 'load') setIsLoading(true);

    try {
      // Wszystkie aktywne kategorie (główne i podkategorie) — drzewo filtrów.
      const { data: catsData } = await supabase
        .from('warehouse_categories')
        .select('id, name, icon, color, level, parent_id')
        .eq('is_active', true)
        .order('order_index')
        .order('name');

      setCategories(catsData ?? []);

      // Fetch all equipment items
      const { data: itemsData } = await supabase
        .from('equipment_items')
        .select(`
          id, name, brand, model, thumbnail_url, warehouse_category_id,
          warehouse_categories ( name, color )
        `)
        .eq('is_active', true)
        .order('name')
        .limit(500);

      // Fetch all kits
      const { data: kitsData } = await supabase
        .from('equipment_kits')
        .select(`
          id, name, thumbnail_url, warehouse_category_id,
          warehouse_categories ( name, color )
        `)
        .eq('is_active', true)
        .order('name');

      // Fetch unit counts for all items
      const allItemIds = (itemsData ?? []).map((i: any) => i.id);
      let unitCounts: Record<string, { total: number; available: number }> = {};

      if (allItemIds.length > 0) {
        const { data: units } = await supabase
          .from('equipment_units')
          .select('equipment_id, status')
          .in('equipment_id', allItemIds);

        if (units) {
          for (const unit of units) {
            if (!unitCounts[unit.equipment_id]) {
              unitCounts[unit.equipment_id] = { total: 0, available: 0 };
            }
            unitCounts[unit.equipment_id].total++;
            if (unit.status === 'available') {
              unitCounts[unit.equipment_id].available++;
            }
          }
        }
      }

      const mappedItems: EquipmentListItem[] = (itemsData ?? []).map((item: any) => ({
        id: item.id,
        name: item.name,
        brand: item.brand,
        model: item.model,
        thumbnail_url: item.thumbnail_url,
        warehouse_category_id: item.warehouse_category_id,
        category_name: item.warehouse_categories?.name ?? null,
        category_color: item.warehouse_categories?.color ?? null,
        is_kit: false,
        unit_count: unitCounts[item.id]?.total ?? 0,
        available_count: unitCounts[item.id]?.available ?? 0,
      }));

      const mappedKits: EquipmentListItem[] = (kitsData ?? []).map((kit: any) => ({
        id: kit.id,
        name: kit.name,
        brand: null,
        model: null,
        thumbnail_url: kit.thumbnail_url,
        warehouse_category_id: kit.warehouse_category_id,
        category_name: kit.warehouse_categories?.name ?? null,
        category_color: kit.warehouse_categories?.color ?? null,
        is_kit: true,
        unit_count: 0,
        available_count: 0,
      }));

      setItems([...mappedKits, ...mappedItems]);
    } catch (error) {
      console.error('Error fetching equipment:', error);
    } finally {
      setIsLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  useEffect(() => {
    if (refreshKey > 0) void fetchData('silent');
  }, [refreshKey, fetchData]);

  const selectedCategoryId = scope.startsWith('cat:') ? scope.slice(4) : null;
  const byId = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories]);

  // Wybrana kategoria zniknęła (wyłączona w CRM) — wracamy do „Wszystko”.
  useEffect(() => {
    if (selectedCategoryId && categories.length && !byId.has(selectedCategoryId)) setScope('all');
  }, [selectedCategoryId, categories.length, byId]);

  const isUncategorized = useCallback(
    (item: EquipmentListItem) => !item.warehouse_category_id || !byId.has(item.warehouse_category_id),
    [byId],
  );
  const tree = useMemo(() => buildCategoryTree(categories, items, selectedCategoryId), [categories, items, selectedCategoryId]);
  const counts = useMemo(() => ({
    all: items.length,
    equipment: items.filter((item) => !item.is_kit).length,
    kits: items.filter((item) => item.is_kit).length,
    none: items.filter(isUncategorized).length,
  }), [items, isUncategorized]);

  /** „Dźwięk › Głośniki” — ścieżka kategorii. */
  const categoryPath = useCallback((id: string) => {
    const names: string[] = [];
    let current = byId.get(id);
    for (let guard = 0; current && guard < 12; guard += 1) {
      names.unshift(current.name);
      current = current.parent_id ? byId.get(current.parent_id) : undefined;
    }
    return names.join(' › ');
  }, [byId]);

  const scopeLabel = scope === 'equipment' ? 'Tylko sprzęt'
    : scope === 'kits' ? 'Tylko zestawy'
      : scope === 'none' ? 'Bez kategorii'
        : selectedCategoryId ? categoryPath(selectedCategoryId) || 'Kategoria' : 'Wszystko';
  const scopeIcon: FeatherName = scope === 'equipment' ? 'package' : scope === 'kits' ? 'archive' : scope === 'none' ? 'help-circle' : 'folder';

  const filteredItems = useMemo(() => {
    let result = items;

    if (scope === 'equipment') result = result.filter((i) => !i.is_kit);
    else if (scope === 'kits') result = result.filter((i) => i.is_kit);
    else if (scope === 'none') result = result.filter(isUncategorized);
    else if (selectedCategoryId) {
      const branch = categoryBranch(categories, selectedCategoryId);
      result = result.filter((i) => !!i.warehouse_category_id && branch.has(i.warehouse_category_id));
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(
        (i) =>
          i.name.toLowerCase().includes(q) ||
          (i.brand && i.brand.toLowerCase().includes(q)) ||
          (i.model && i.model.toLowerCase().includes(q))
      );
    }

    return result;
  }, [items, scope, selectedCategoryId, categories, isUncategorized, searchQuery]);

  const openPanel = () => {
    // Gałąź wybranej kategorii rozwinięta.
    if (selectedCategoryId) {
      setExpanded((current) => {
        const next = new Set(current);
        let parent = byId.get(selectedCategoryId)?.parent_id;
        for (let guard = 0; parent && guard < 12; guard += 1) {
          next.add(parent);
          parent = byId.get(parent)?.parent_id;
        }
        return next;
      });
    }
    setPanelOpen(true);
  };

  const choose = (next: Scope) => {
    setScope(next);
    setPanelOpen(false);
  };

  const toggleBranch = (id: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderNode = (node: CategoryNode): React.ReactNode => {
    const { category } = node;
    const selected = selectedCategoryId === category.id;
    const open = expanded.has(category.id);
    const icon = (category.icon && ICON_MAP[category.icon]) || 'folder';
    return (
      <React.Fragment key={category.id}>
        <PanelRow
          leading={(
            <View style={styles.categoryIcon}>
              <Feather name={icon} size={node.depth ? 16 : 18} color={selected ? colors.primary.gold : category.color || colors.text.secondary} />
            </View>
          )}
          label={category.name}
          count={node.count}
          selected={selected}
          depth={node.depth}
          onPress={() => choose(`cat:${category.id}`)}
          accessibilityLabel={`${category.name}, pozycji: ${node.count}`}
          trailing={node.children.length ? (
            <TouchableOpacity
              onPress={() => toggleBranch(category.id)}
              hitSlop={8}
              style={styles.expand}
              accessibilityRole="button"
              accessibilityState={{ expanded: open }}
              accessibilityLabel={`${open ? 'Zwiń' : 'Rozwiń'} ${category.name}`}
            >
              <Feather name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.text.secondary} />
            </TouchableOpacity>
          ) : <View style={styles.expand} />}
        />
        {open ? node.children.map(renderNode) : null}
      </React.Fragment>
    );
  };

  const handleItemPress = (item: EquipmentListItem) => {
    if (onItemPress) onItemPress(item);
  };

  const renderItem = ({ item }: { item: EquipmentListItem }) => (
    <TouchableOpacity
      style={styles.itemCard}
      onPress={() => handleItemPress(item)}
      activeOpacity={0.7}
    >
      {item.thumbnail_url ? (
        <Image source={{ uri: item.thumbnail_url }} style={styles.itemImage} />
      ) : (
        <View style={[styles.itemImagePlaceholder, item.is_kit && styles.kitPlaceholder]}>
          <Feather
            name={item.is_kit ? 'archive' : 'package'}
            size={20}
            color={item.is_kit ? colors.primary.gold : colors.text.tertiary}
          />
        </View>
      )}
      <View style={styles.itemInfo}>
        <View style={styles.itemNameRow}>
          {item.is_kit && (
            <View style={styles.kitBadge}>
              <Text style={styles.kitBadgeText}>KIT</Text>
            </View>
          )}
          <Text style={styles.itemName} numberOfLines={1}>
            {item.name}
          </Text>
        </View>
        {(item.brand || item.model) && (
          <Text style={styles.itemSubtitle} numberOfLines={1}>
            {[item.brand, item.model].filter(Boolean).join(' ')}
          </Text>
        )}
        <View style={styles.itemFooter}>
          {item.category_name && (
            <View style={styles.categoryTag}>
              <View
                style={[styles.categoryDot, { backgroundColor: item.category_color || colors.primary.gold }]}
              />
              <Text style={styles.categoryTagText} numberOfLines={1}>
                {item.category_name}
              </Text>
            </View>
          )}
          {!item.is_kit && item.unit_count > 0 && (
            <View style={styles.availabilityBadge}>
              <View
                style={[
                  styles.availDot,
                  { backgroundColor: item.available_count > 0 ? colors.status.success : colors.status.error },
                ]}
              />
              <Text style={styles.availText}>
                {item.available_count}/{item.unit_count}
              </Text>
            </View>
          )}
        </View>
      </View>
      <Feather name="chevron-right" size={16} color={colors.text.tertiary} />
    </TouchableOpacity>
  );

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.primary.gold} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Filtry (panel) i wyszukiwarka */}
      <View style={styles.searchRow}>
        <TouchableOpacity
          style={[styles.filterButton, scope !== 'all' && styles.filterButtonActive]}
          onPress={openPanel}
          accessibilityRole="button"
          accessibilityLabel={`Filtry: ${scopeLabel}`}
          accessibilityHint="Otwiera panel z kategoriami i rodzajem pozycji"
        >
          <Feather name="sliders" size={18} color={scope !== 'all' ? colors.background.primary : colors.primary.gold} />
        </TouchableOpacity>
        <View style={styles.searchContainer}>
          <Feather name="search" size={16} color={colors.text.tertiary} />
          <TextInput
            style={styles.searchInput}
            placeholder="Szukaj sprzętu..."
            placeholderTextColor={colors.text.tertiary}
            value={searchQuery}
            onChangeText={setSearchQuery}
            returnKeyType="search"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={8} accessibilityLabel="Wyczyść wyszukiwanie">
              <Feather name="x" size={16} color={colors.text.tertiary} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Wybrany filtr i liczba wyników */}
      <View style={styles.resultsBar}>
        {scope !== 'all' ? (
          <TouchableOpacity
            style={styles.activeFilter}
            onPress={() => setScope('all')}
            accessibilityRole="button"
            accessibilityLabel={`Wyczyść filtr: ${scopeLabel}`}
          >
            <Feather name={scopeIcon} size={12} color={colors.primary.gold} />
            <Text style={styles.activeFilterText} numberOfLines={1}>{scopeLabel}</Text>
            <Feather name="x" size={13} color={colors.primary.gold} />
          </TouchableOpacity>
        ) : null}
        <Text style={styles.resultsText}>{elementsLabel(filteredItems.length)}</Text>
      </View>

      {/* Items list */}
      <FlatList
        data={filteredItems}
        keyExtractor={(item) => `${item.is_kit ? 'kit' : 'eq'}-${item.id}`}
        renderItem={renderItem}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => fetchData('refresh')}
            tintColor={colors.primary.gold}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Feather name="inbox" size={48} color={colors.text.tertiary} />
            <Text style={styles.emptyText}>Brak wyników</Text>
            <Text style={styles.emptySubtext}>
              {searchQuery
                ? `Nie znaleziono "${searchQuery}"`
                : scope === 'all' ? 'Brak sprzętu w magazynie' : `Brak pozycji: ${scopeLabel}`}
            </Text>
          </View>
        }
      />

      <SidePanel visible={panelOpen} onClose={() => setPanelOpen(false)} title="Filtry" label="panel filtrów">
        <PanelSection title="Widok" />
        <PanelRow leading={<PanelIcon name="grid" active={scope === 'all'} />} label="Wszystko" count={counts.all}
          selected={scope === 'all'} onPress={() => choose('all')} />
        <PanelRow leading={<PanelIcon name="package" active={scope === 'equipment'} />} label="Tylko sprzęt" count={counts.equipment}
          selected={scope === 'equipment'} onPress={() => choose('equipment')} />
        <PanelRow leading={<PanelIcon name="archive" active={scope === 'kits'} />} label="Tylko zestawy" count={counts.kits}
          selected={scope === 'kits'} onPress={() => choose('kits')} />

        <PanelSection
          title="Kategorie"
          action={expanded.size ? 'Zwiń' : tree.some((node) => node.children.length) ? 'Rozwiń' : null}
          onAction={() => setExpanded(expanded.size ? new Set() : new Set(tree.filter((node) => node.children.length).map((node) => node.category.id)))}
        />
        {tree.length === 0 ? <Text style={styles.panelHint}>Brak kategorii z pozycjami.</Text> : tree.map(renderNode)}
        {counts.none > 0 ? (
          <PanelRow leading={<PanelIcon name="help-circle" active={scope === 'none'} />} label="Bez kategorii" count={counts.none}
            selected={scope === 'none'} onPress={() => choose('none')} />
        ) : null}
      </SidePanel>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background.primary,
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background.primary,
  },
  // Przycisk filtrów i wyszukiwarka węższa o jego szerokość (jak w Poczcie).
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
  filterButton: {
    width: 44,
    alignSelf: 'stretch',
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: colors.background.secondary,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  filterButtonActive: {
    backgroundColor: colors.primary.gold,
    borderColor: colors.primary.gold,
  },
  searchContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.background.secondary,
    borderRadius: 10,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  searchInput: {
    flex: 1,
    color: colors.text.primary,
    fontSize: 14,
  },
  resultsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexShrink: 0,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  activeFilter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 14,
    backgroundColor: colors.primary.gold + '20',
    borderWidth: 1,
    borderColor: colors.primary.gold + '80',
  },
  activeFilterText: {
    flexShrink: 1,
    fontSize: 12,
    color: colors.primary.gold,
    fontWeight: '600',
  },
  resultsText: {
    fontSize: 11,
    color: colors.text.tertiary,
  },
  categoryIcon: {
    width: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  expand: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  panelHint: {
    fontSize: 12,
    color: colors.text.tertiary,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  list: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.xl,
  },
  itemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.background.secondary,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  itemImage: {
    width: 50,
    height: 50,
    borderRadius: 8,
    backgroundColor: colors.background.tertiary,
  },
  itemImagePlaceholder: {
    width: 50,
    height: 50,
    borderRadius: 8,
    backgroundColor: colors.background.tertiary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kitPlaceholder: {
    backgroundColor: colors.primary.gold + '15',
  },
  itemInfo: {
    flex: 1,
    marginLeft: 12,
  },
  itemNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  kitBadge: {
    backgroundColor: colors.primary.gold,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 3,
  },
  kitBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.background.primary,
    letterSpacing: 0.5,
  },
  itemName: {
    fontFamily: 'MBFAtom',
    textTransform: 'uppercase',
    fontSize: 14,
    fontWeight: '400',
    color: colors.text.primary,
    flex: 1,
  },
  itemSubtitle: {
    fontSize: 12,
    color: colors.text.secondary,
    marginTop: 2,
  },
  itemFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    gap: 10,
  },
  categoryTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  categoryDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  categoryTagText: {
    fontSize: 11,
    color: colors.text.tertiary,
    maxWidth: 120,
  },
  availabilityBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  availDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  availText: {
    fontSize: 11,
    color: colors.text.tertiary,
  },
  emptyState: {
    alignItems: 'center',
    paddingTop: 80,
    gap: spacing.sm,
  },
  emptyText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text.secondary,
  },
  emptySubtext: {
    fontSize: 13,
    color: colors.text.tertiary,
    textAlign: 'center',
    paddingHorizontal: spacing.xl,
  },
});
