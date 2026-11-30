import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';

import { Chip, Sheet, SheetActions, SmallButton, kit, useNotice, NoticeScope } from '../../Inquiries/InquiryKit';
import { eventCardAction, eventCardQuery, eventCardTab } from '../../../lib/eventCardApi';
import { openInCrmWeb } from '../../../navigation/navigationRef';
import { useContentWidth } from '../../../hooks/useTabletLayout';
import { colors, glow, spacing, tone } from '../../../theme';

/*
 * Zakładka „Sprzęt” eventu w telefonie i na tablecie — 1:1 z zakładką Sprzęt w CRM (`EventEquipmentTab`) i na Macu
 * (`EventEquipmentTab`), przez to samo API serwera (`op=tab&tab=equipment`, czynności `op=tabAction`): lista sprzętu,
 * zestawów i kabli z ilościami i dostępnością w terminie eventu (te same limity „max ustawienia” co w CRM), pozycje z oferty
 * (usunięcie z oferty = ukrycie, „Przywróć”), opcjonalne, wynajem zewnętrzny, załadowane; zmiana ilości, usuwanie,
 * „Dodaj sprzęt” z katalogu (sprzęt i zestawy dostępne w terminie), „Importuj z kalkulacji” z listą braków, „Zamień na inny
 * sprzęt” (alternatywy z kategorii z dostępnością), „Kto rezerwuje w tym terminie?” (z telefonem do autora eventu),
 * zawartość zestawu na checkliście, sprzęt zewnętrzny z kalkulacji. Po potwierdzeniu wydania (checklista) listy nie da się
 * zmieniać — jak w CRM. Wynajem od podwykonawcy, komponenty i konflikty ofert — w CRM („Otwórz w CRM”).
 * Uprawnienia i walidacje liczy serwer (RLS).
 */

type ItemKind = 'item' | 'kit' | 'cable';
type Availability = {
  total_quantity: number; reserved_quantity: number; used_by_this_event: number; available_in_term: number; max_add: number; max_set: number;
};
type KitPart = { name: string; brand: string; model: string; category: string; quantity: number };
type EquipmentRow = {
  id: string;
  kind: ItemKind;
  key: string | null;
  equipmentId: string | null;
  kitId: string | null;
  cableId: string | null;
  warehouseCategoryId: string | null;
  expandInChecklist: boolean;
  name: string;
  brand: string;
  model: string;
  category: string;
  thumbnail: string | null;
  cableLength: number | null;
  unit: string;
  quantity: number;
  status: string;
  fromOffer: boolean;
  autoAdded: boolean;
  optional: boolean;
  rental: boolean;
  removed: boolean;
  loaded: boolean;
  loadedBy: { name: string } | null;
  notes: string;
  kitItems: KitPart[];
};
type EquipmentData = {
  event: { name: string; hasShortage: boolean; checklistModified: boolean; loadingConfirmed: boolean };
  rows: EquipmentRow[];
  availability: Record<string, Availability>;
  availabilityLoaded: boolean;
  reviews: Array<{ id: string; name: string }>;
  hasUnresolvedConflicts: boolean;
  calculationId: string | null;
  external: Array<{ name: string; quantity: number; unit: string; description: string }>;
};
type ImportConflict = { name: string; quantity: number; available: number; equipmentId: string; type: string };
type AlternativesRequest = {
  rowId: string | null; equipmentId: string | null; categoryId: string | null; oldName: string; deficit: number | null; quantity: number; conflictIndex: number | null;
};
type ReservationsRequest = { kind: 'item' | 'kit'; id: string; name: string };
type CatalogEntry = {
  id: string;
  kind: 'item' | 'kit';
  name: string;
  brand?: string;
  model?: string;
  description?: string;
  category: string;
  mainCategory: string | null;
  thumbnail: string | null;
  total: number;
  availableInTerm: number;
  maxAdd: number;
};

const KIND_LABELS: Record<ItemKind, string> = { item: 'Sprzęt', kit: 'Zestaw', cable: 'Kabel' };
const num = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);

/** Limity pozycji jak `getUiLimits` w CRM: ile jest w evencie, ile można jeszcze dodać i do ilu ustawić. */
function limitsOf(availability: Availability | undefined) {
  if (!availability) return null;
  const used = num(availability.used_by_this_event);
  const availableInTerm = num(availability.available_in_term);
  const maxAdd = Number.isFinite(Number(availability.max_add)) ? num(availability.max_add) : Math.max(0, availableInTerm - used);
  const maxSet = Number.isFinite(Number(availability.max_set)) ? num(availability.max_set) : used + maxAdd;
  return { used, availableInTerm, maxAdd, maxSet, total: num(availability.total_quantity), reserved: num(availability.reserved_quantity) };
}

export function EquipmentTab({
  eventId,
  canEdit,
  refreshKey,
  onChanged,
}: {
  eventId: string;
  /** Osoba prowadzi event albo zarządza magazynem — zmiany listy (serwer i tak sprawdza uprawnienia). */
  canEdit: boolean;
  refreshKey?: number;
  /** Po zmianie listy (np. odświeżenie checklisty i kroków). */
  onChanged?: () => void;
}) {
  const [state, setState] = useState<{ eventId: string; data: EquipmentData; locked: boolean } | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [busyRow, setBusyRow] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [menuRow, setMenuRow] = useState<EquipmentRow | null>(null);
  const [alternatives, setAlternatives] = useState<AlternativesRequest | null>(null);
  const [reservationsFor, setReservationsFor] = useState<ReservationsRequest | null>(null);
  const [importConflicts, setImportConflicts] = useState<ImportConflict[]>([]);
  const [resolvedConflicts, setResolvedConflicts] = useState<number[]>([]);
  const notice = useNotice();
  const sheetOpen = catalogOpen || Boolean(menuRow) || Boolean(alternatives) || Boolean(reservationsFor);
  const version = useRef(0);
  const width = useContentWidth();
  const twoColumns = width >= 900;

  const load = useCallback(async () => {
    const current = ++version.current;
    try {
      const [data, checklist] = await Promise.all([
        eventCardTab<EquipmentData>(eventId, 'equipment'),
        eventCardTab<{ checklist: { dispatch?: { confirmed_at?: string | null } } | null; status: string }>(eventId, 'equipment-checklist').catch(() => null),
      ]);
      if (current !== version.current) return;
      // Lista zamknięta po potwierdzeniu wydania na checkliście etapów (jak w CRM i na Macu).
      const locked = Boolean(checklist?.checklist?.dispatch?.confirmed_at);
      setState({ eventId, data, locked });
      setError('');
    } catch (cause: any) {
      if (current === version.current) setError(cause?.message || 'Nie udało się wczytać sprzętu.');
    }
  }, [eventId]);

  useEffect(() => {
    setSearch('');
    setExpanded({});
    setImportConflicts([]);
    setResolvedConflicts([]);
    void load();
  }, [load]);

  const lastRefresh = useRef(refreshKey);
  useEffect(() => {
    if (refreshKey === lastRefresh.current) return;
    lastRefresh.current = refreshKey;
    void load();
  }, [refreshKey, load]);

  const data = state?.eventId === eventId ? state.data : null;
  const editable = canEdit && !state?.locked;

  const rows = useMemo(() => {
    if (!data) return [];
    const phrase = search.trim().toLocaleLowerCase('pl-PL');
    const visible = phrase
      ? data.rows.filter((row) => [row.name, row.brand, row.model, row.category].some((value) => (value || '').toLocaleLowerCase('pl-PL').includes(phrase)))
      : data.rows;
    // Aktywne pozycje przed usuniętymi z oferty; w grupie — kategoria, potem nazwa.
    return [...visible].sort((a, b) => Number(a.removed) - Number(b.removed)
      || (a.category || '').localeCompare(b.category || '', 'pl') || (a.name || '').localeCompare(b.name || '', 'pl'));
  }, [data, search]);

  const run = async (label: string, rowId: string | null, action: string, payload: Record<string, unknown>, success?: string) => {
    if (busyRow) return;
    setBusyRow(rowId ?? '*');
    const result = await notice.run(label, async () => {
      const reply = await eventCardAction<{ ok?: boolean; message?: string | null; level?: string }>(eventId, 'equipment', action, payload);
      return reply;
    });
    setBusyRow(null);
    if (result) {
      notice.notify(result.message || success || 'Zapisano');
      await load();
      onChanged?.();
    }
  };

  const changeQuantity = (row: EquipmentRow, next: number) => {
    const limits = row.key && data ? limitsOf(data.availability[row.key]) : null;
    if (next < 1) return;
    if (limits && next > Math.max(1, limits.maxSet) && next > row.quantity) {
      notice.notify(`Maksymalnie możesz ustawić: ${Math.max(1, limits.maxSet)} ${row.unit}`, true);
      return;
    }
    void run('Zapisywanie ilości…', row.id, 'quantity', { rowId: row.id, quantity: next }, 'Zmieniono ilość');
  };

  const remove = (row: EquipmentRow) => {
    Alert.alert(
      row.autoAdded ? 'Ukryj pozycję z oferty' : 'Usuń sprzęt',
      row.autoAdded
        ? `„${row.name}” pochodzi z oferty — zostanie ukryte na liście (można przywrócić).`
        : `Czy na pewno usunąć „${row.name}” z eventu?`,
      [
        { text: 'Anuluj', style: 'cancel' },
        { text: row.autoAdded ? 'Ukryj' : 'Usuń', style: 'destructive', onPress: () => void run('Usuwanie…', row.id, 'remove', { rowId: row.id }) },
      ],
    );
  };

  const importCalculation = () => {
    Alert.alert('Importuj z kalkulacji', 'Dodać do listy sprzęt magazynowy z zaakceptowanej kalkulacji? Pozycje już na liście dostaną większe ilości w granicach dostępności.', [
      { text: 'Anuluj', style: 'cancel' },
      { text: 'Importuj', onPress: () => void runImport() },
    ]);
  };

  const runImport = async () => {
    if (busyRow) return;
    setBusyRow('*');
    const result = await notice.run('Import z kalkulacji…', () =>
      eventCardAction<{ level?: string; message?: string; conflicts?: ImportConflict[] }>(eventId, 'equipment', 'importCalculation', {}));
    setBusyRow(null);
    if (!result) return;
    const conflicts = Array.isArray(result.conflicts) ? result.conflicts : [];
    setImportConflicts(conflicts);
    setResolvedConflicts([]);
    notice.notify(result.message || 'Zaimportowano sprzęt z kalkulacji', result.level === 'error');
    await load();
    onChanged?.();
  };

  const suggestAlternative = (row: EquipmentRow) => {
    if (row.kind === 'kit') {
      notice.notify('Alternatywy dla zestawów nie są jeszcze obsługiwane');
      return;
    }
    setAlternatives({ rowId: row.id, equipmentId: row.equipmentId, categoryId: row.warehouseCategoryId, oldName: row.name, deficit: null, quantity: Math.max(1, row.quantity), conflictIndex: null });
  };

  const showReservations = (row: EquipmentRow) => {
    const id = row.kind === 'kit' ? row.kitId : row.equipmentId;
    if (!id || row.kind === 'cable') return;
    setReservationsFor({ kind: row.kind === 'kit' ? 'kit' : 'item', id, name: row.name });
  };

  const rowMenuActions = (row: EquipmentRow) => {
    const limits = row.key && data ? limitsOf(data.availability[row.key]) : null;
    const actions: Array<{ label: string; icon: React.ComponentProps<typeof Feather>['name']; danger?: boolean; onPress: () => void }> = [];
    if (row.kind === 'kit') {
      actions.push({ label: expanded[row.id] ? 'Zwiń zawartość' : 'Pokaż zawartość', icon: 'list', onPress: () => setExpanded((current) => ({ ...current, [row.id]: !current[row.id] })) });
      if (editable) {
        actions.push({
          label: row.expandInChecklist ? 'Ukryj zawartość na checkliście' : 'Drukuj zawartość na checkliście',
          icon: 'printer',
          onPress: () => void run('Zapisywanie…', row.id, 'expand', { rowId: row.id, expand: !row.expandInChecklist }, 'Zaktualizowano'),
        });
      }
    }
    if (row.kind !== 'cable' && (limits?.reserved ?? 0) > 0) actions.push({ label: 'Kto rezerwuje w tym terminie?', icon: 'users', onPress: () => showReservations(row) });
    if (editable && !row.removed) {
      if (row.kind === 'item') actions.push({ label: 'Zamień na inny sprzęt…', icon: 'repeat', onPress: () => suggestAlternative(row) });
      actions.push({ label: row.autoAdded ? 'Usuń z eventu (z oferty)' : 'Usuń z eventu', icon: 'trash-2', danger: true, onPress: () => remove(row) });
    }
    if (editable && row.removed) actions.push({ label: 'Przywróć z oferty', icon: 'rotate-ccw', onPress: () => void run('Przywracanie…', row.id, 'restore', { rowId: row.id }, 'Zaktualizowano') });
    return actions;
  };

  if (!data) {
    return (
      <View style={styles.centered}>
        {error ? (
          <>
            <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text>
            <TouchableOpacity accessibilityRole="button" onPress={() => void load()}><Text style={styles.link}>Odśwież</Text></TouchableOpacity>
          </>
        ) : <ActivityIndicator color={colors.primary.gold} />}
      </View>
    );
  }

  const activeCount = data.rows.filter((row) => !row.removed).length;

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.heading}>Sprzęt</Text>
          <Text style={styles.description}>{activeCount} {activeCount === 1 ? 'pozycja' : 'pozycji'} · dostępność w terminie eventu</Text>
        </View>
        {editable ? <SmallButton label="Dodaj sprzęt" icon="plus" primary onPress={() => setCatalogOpen(true)} /> : null}
        {editable && data.calculationId ? <SmallButton label="Importuj z kalkulacji" icon="download" onPress={importCalculation} /> : null}
        <SmallButton label="Otwórz w CRM" icon="external-link" onPress={() => openInCrmWeb(`/crm/events/${eventId}?tab=equipment`)} />
      </View>

      {state?.locked ? (
        <View style={styles.banner}><Feather name="lock" size={15} color={colors.primary.gold} /><Text style={styles.bannerText}>Wydanie sprzętu jest potwierdzone — listy nie można już zmieniać.</Text></View>
      ) : null}
      {data.event.hasShortage ? (
        <View style={[styles.banner, styles.bannerWarn]}><Feather name="alert-triangle" size={15} color={tone('#fbbf24')} /><Text style={styles.bannerText}>W evencie brakuje sprzętu — sprawdź pozycje oznaczone na czerwono.</Text></View>
      ) : null}
      {data.hasUnresolvedConflicts ? (
        <View style={[styles.banner, styles.bannerWarn]}><Feather name="alert-circle" size={15} color={tone('#fbbf24')} /><Text style={styles.bannerText}>Oferta ma nierozwiązane konflikty sprzętu — rozwiąż je w CRM.</Text></View>
      ) : null}
      {data.reviews.length ? (
        <View style={styles.banner}><Feather name="layers" size={15} color={colors.primary.gold} /><Text style={styles.bannerText}>Komponenty do sprawdzenia: {data.reviews.map((review) => review.name).join(', ')} — w CRM.</Text></View>
      ) : null}
      {data.event.checklistModified ? (
        <Text style={styles.muted}>Lista zmieniła się po wygenerowaniu checklisty PDF — wygeneruj ją ponownie w zakładce Checklista.</Text>
      ) : null}
      {notice.scope.toast && !sheetOpen ? (
        <View style={[styles.banner, notice.scope.toast.error ? styles.bannerError : styles.bannerOk]} accessibilityLiveRegion="polite">
          <Feather name={notice.scope.toast.error ? 'alert-circle' : 'check-circle'} size={15} color={notice.scope.toast.error ? colors.status.error : colors.status.success} />
          <Text style={styles.bannerText}>{notice.scope.toast.text}</Text>
        </View>
      ) : null}

      {importConflicts.length ? (
        <View style={[styles.section, styles.conflicts]}>
          <View style={styles.conflictsHeader}>
            <Feather name="alert-triangle" size={15} color={colors.status.error} />
            <Text style={[styles.name, styles.flex]}>Braki magazynowe (z importu kalkulacji){resolvedConflicts.length ? ` · ${resolvedConflicts.length}/${importConflicts.length} rozwiązane` : ''}</Text>
            <TouchableOpacity onPress={() => { setImportConflicts([]); setResolvedConflicts([]); }} accessibilityRole="button" accessibilityLabel="Zamknij listę braków" style={styles.iconButton}>
              <Feather name="x" size={16} color={colors.text.secondary} />
            </TouchableOpacity>
          </View>
          {importConflicts.map((conflict, index) => {
            const resolved = resolvedConflicts.includes(index);
            const deficit = Math.max(1, Math.trunc(conflict.quantity - conflict.available));
            return (
              <View key={`${conflict.equipmentId}-${index}`} style={styles.conflictRow}>
                <View style={styles.flex}>
                  <Text style={[styles.name, resolved && styles.removedText]}>{conflict.name}</Text>
                  {!resolved ? <Text style={[styles.muted, { color: tone('#f87171') }]}>brakuje {deficit} szt. (potrzeba: {Math.trunc(conflict.quantity)}, dostępne: {Math.trunc(conflict.available)})</Text> : null}
                </View>
                {!resolved && editable ? (
                  conflict.type === 'kit'
                    ? <Text style={styles.muted}>Zestaw — w CRM</Text>
                    : <SmallButton label="Szukaj alternatywy" icon="repeat" onPress={() => setAlternatives({
                      rowId: null, equipmentId: conflict.equipmentId, categoryId: null, oldName: conflict.name, deficit, quantity: deficit, conflictIndex: index,
                    })} />
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}

      <View style={styles.search}>
        <Feather name="search" size={16} color={colors.text.tertiary} />
        <TextInput value={search} onChangeText={setSearch} placeholder="Szukaj w sprzęcie eventu…" placeholderTextColor={colors.text.tertiary} style={styles.searchInput} />
        {search ? <TouchableOpacity onPress={() => setSearch('')} accessibilityLabel="Wyczyść"><Feather name="x" size={16} color={colors.text.tertiary} /></TouchableOpacity> : null}
      </View>

      {rows.length === 0 ? (
        <View style={styles.empty}>
          <Feather name="package" size={34} color={colors.text.tertiary} />
          <Text style={styles.muted}>{search ? 'Brak pozycji dla tego wyszukiwania.' : 'Event nie ma jeszcze sprzętu.'}</Text>
        </View>
      ) : (
        <View style={[styles.grid, twoColumns && styles.gridTwo]}>
          {rows.map((row) => {
            const limits = row.key ? limitsOf(data.availability[row.key]) : null;
            // Konflikt jak na Macu i w CRM: dostępność w terminie mniejsza niż zajęta przez event (`max_add` < 0).
            const shortage = !row.removed && row.key != null && num(data.availability[row.key]?.max_add) < 0;
            const decision = (shortage || row.optional || row.rental) && editable && !row.removed;
            const busy = busyRow === row.id;
            const open = Boolean(expanded[row.id]);
            return (
              <View key={row.id} style={[styles.card, twoColumns && styles.cardHalf, row.removed && styles.cardRemoved, shortage && styles.cardShortage]}>
                <View style={styles.cardTop}>
                  {row.thumbnail ? <Image source={{ uri: row.thumbnail }} style={styles.thumb} /> : (
                    <View style={[styles.thumb, styles.thumbEmpty]}><Feather name={row.kind === 'kit' ? 'box' : row.kind === 'cable' ? 'link' : 'package'} size={18} color={colors.primary.gold} /></View>
                  )}
                  <View style={styles.flex}>
                    <Text style={[styles.name, row.removed && styles.removedText]} numberOfLines={2}>{row.name}</Text>
                    <Text style={styles.muted} numberOfLines={1}>
                      {[KIND_LABELS[row.kind], [row.brand, row.model].filter(Boolean).join(' '), row.category, row.cableLength ? `${row.cableLength} m` : ''].filter(Boolean).join(' · ')}
                    </Text>
                    <View style={styles.badges}>
                      {row.fromOffer ? <Text style={styles.badge}>z oferty</Text> : null}
                      {row.optional ? <Text style={styles.badge}>opcjonalne</Text> : null}
                      {row.rental ? <Text style={[styles.badge, styles.badgeBlue]}>wynajem zewnętrzny</Text> : null}
                      {row.loaded ? <Text style={[styles.badge, styles.badgeGreen]}>załadowane{row.loadedBy ? ` · ${row.loadedBy.name}` : ''}</Text> : null}
                      {row.removed ? <Text style={[styles.badge, styles.badgeMuted]}>ukryte z oferty</Text> : null}
                      {shortage ? <Text style={[styles.badge, styles.badgeRed]}>brak dostępności</Text> : null}
                    </View>
                  </View>
                </View>
                {limits && !row.removed ? (
                  <Text style={[styles.muted, shortage && { color: tone('#f87171') }]}>
                    {limits.maxAdd > 0 ? `${limits.maxAdd} do dodania · ` : ''}maks. {limits.maxSet} · zarezerw. {limits.reserved} · magazyn {limits.total}
                  </Text>
                ) : null}
                {row.notes ? <Text style={styles.notes}>{row.notes}</Text> : null}
                <View style={styles.actions}>
                  {!row.removed ? (
                    editable && row.key ? (
                      <View style={styles.stepper}>
                        <TouchableOpacity onPress={() => changeQuantity(row, row.quantity - 1)} disabled={busy || row.quantity <= 1}
                          style={[styles.stepButton, (busy || row.quantity <= 1) && styles.disabled]} accessibilityRole="button" accessibilityLabel={`Zmniejsz ilość: ${row.name}`}>
                          <Feather name="minus" size={16} color={colors.text.primary} />
                        </TouchableOpacity>
                        {busy ? <ActivityIndicator size="small" color={colors.primary.gold} style={styles.stepValue} /> : <Text style={styles.stepValue}>{row.quantity} {row.unit}</Text>}
                        <TouchableOpacity onPress={() => changeQuantity(row, row.quantity + 1)} disabled={busy || (limits != null && row.quantity >= Math.max(1, limits.maxSet))}
                          style={[styles.stepButton, (busy || (limits != null && row.quantity >= Math.max(1, limits.maxSet))) && styles.disabled]} accessibilityRole="button" accessibilityLabel={`Zwiększ ilość: ${row.name}`}>
                          <Feather name="plus" size={16} color={colors.text.primary} />
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <Text style={styles.quantity}>{row.quantity} {row.unit}</Text>
                    )
                  ) : null}
                  <View style={styles.flex} />
                  {row.kind === 'kit' && row.kitItems.length ? (
                    <TouchableOpacity onPress={() => setExpanded((current) => ({ ...current, [row.id]: !open }))} style={styles.iconButton}
                      accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`Skład zestawu ${row.name}`}>
                      <Feather name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.text.secondary} />
                    </TouchableOpacity>
                  ) : null}
                  {editable && row.removed ? (
                    <SmallButton label="Przywróć" icon="rotate-ccw" disabled={busy} onPress={() => void run('Przywracanie…', row.id, 'restore', { rowId: row.id }, 'Zaktualizowano')} />
                  ) : null}
                  {rowMenuActions(row).length ? (
                    <TouchableOpacity onPress={() => setMenuRow(row)} disabled={busy} style={styles.iconButton} accessibilityRole="button" accessibilityLabel={`Czynności: ${row.name}`}>
                      <Feather name="more-horizontal" size={18} color={colors.text.secondary} />
                    </TouchableOpacity>
                  ) : null}
                </View>
                {decision ? (
                  <View style={styles.decisions}>
                    <SmallButton label="Usuń" icon="trash-2" danger disabled={busy} onPress={() => remove(row)} />
                    {row.kind === 'item' ? <SmallButton label="Zamień" icon="repeat" primary disabled={busy} onPress={() => suggestAlternative(row)} /> : null}
                    {row.kind !== 'cable' ? <SmallButton label="Kto ma?" icon="users" disabled={busy} onPress={() => showReservations(row)} /> : null}
                    {!row.rental ? <SmallButton label="Wynajem — w CRM" icon="external-link" onPress={() => openInCrmWeb(`/crm/events/${eventId}?tab=equipment`)} /> : null}
                  </View>
                ) : null}
                {open ? (
                  <View style={styles.kitParts}>
                    {row.kitItems.map((part, index) => (
                      <Text key={`${part.name}-${index}`} style={styles.kitPart}>
                        {part.quantity * row.quantity} × {part.name}{part.brand || part.model ? ` (${[part.brand, part.model].filter(Boolean).join(' ')})` : ''}
                      </Text>
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      )}

      {data.external.length ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Sprzęt zewnętrzny z kalkulacji</Text>
          {data.external.map((item, index) => (
            <Text key={`${item.name}-${index}`} style={styles.kitPart}>{item.quantity} {item.unit} × {item.name}{item.description ? ` — ${item.description}` : ''}</Text>
          ))}
        </View>
      ) : null}

      <NoticeScope value={notice.scope}>
        <EquipmentCatalogSheet
          eventId={eventId}
          visible={catalogOpen}
          onClose={() => setCatalogOpen(false)}
          onAdd={async (items) => {
            const result = await notice.run('Dodawanie sprzętu…', () => eventCardAction<{ ok?: boolean; message?: string | null }>(eventId, 'equipment', 'add', { items }));
            if (!result) return false;
            notice.notify(result.message || 'Dodano sprzęt');
            setCatalogOpen(false);
            await load();
            onChanged?.();
            return true;
          }}
        />
        <Sheet
          visible={Boolean(menuRow)}
          title={menuRow?.name || 'Czynności'}
          subtitle={menuRow ? [KIND_LABELS[menuRow.kind], `${menuRow.quantity} ${menuRow.unit}`].join(' · ') : undefined}
          width={460}
          onClose={() => setMenuRow(null)}
          footer={<TouchableOpacity onPress={() => setMenuRow(null)} style={kit.secondary}><Text style={kit.secondaryText}>Zamknij</Text></TouchableOpacity>}
        >
          {menuRow ? rowMenuActions(menuRow).map((action) => (
            <TouchableOpacity
              key={action.label}
              style={styles.menuItem}
              accessibilityRole="button"
              onPress={() => {
                setMenuRow(null);
                // Okno akcji zamyka się przed otwarciem kolejnego (iOS nie pokazuje dwóch okien naraz).
                setTimeout(action.onPress, 350);
              }}
            >
              <Feather name={action.icon} size={17} color={action.danger ? colors.status.error : colors.primary.gold} />
              <Text style={[styles.menuText, action.danger && { color: colors.status.error }]}>{action.label}</Text>
            </TouchableOpacity>
          )) : null}
        </Sheet>
        <AlternativesSheet
          eventId={eventId}
          request={alternatives}
          onClose={() => setAlternatives(null)}
          onReplace={async (alternativeId, quantity) => {
            const request = alternatives;
            if (!request) return;
            const result = await notice.run('Zamiana sprzętu…', () => eventCardAction<{ message?: string | null }>(eventId, 'equipment', 'replace', {
              alternativeId, quantity, oldName: request.oldName, ...(request.rowId ? { rowId: request.rowId } : {}),
            }));
            if (!result) return;
            notice.notify(result.message || 'Sprzęt zamieniony');
            if (request.conflictIndex != null) {
              const index = request.conflictIndex;
              setResolvedConflicts((current) => (current.includes(index) ? current : [...current, index]));
            }
            setAlternatives(null);
            await load();
            onChanged?.();
          }}
        />
        <ReservationsSheet eventId={eventId} request={reservationsFor} onClose={() => setReservationsFor(null)} />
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

const dateTime = (value: string | null) => {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(parsed);
};

/** „Wybierz alternatywny sprzęt” (`EquipmentAlternativesSheet` na Macu): sprzęt z tej samej kategorii z dostępnością w terminie. */
function AlternativesSheet({
  eventId,
  request,
  onClose,
  onReplace,
}: {
  eventId: string;
  request: AlternativesRequest | null;
  onClose: () => void;
  onReplace: (alternativeId: string, quantity: number) => Promise<void>;
}) {
  type Alternative = { id: string; name: string; brand: string; model: string; thumbnail: string | null; total: number; availableInTerm: number };
  const [result, setResult] = useState<{ alternatives: Alternative[]; message: string } | null>(null);
  const [error, setError] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!request) return;
    let active = true;
    setResult(null);
    setError('');
    setQuantity(Math.max(1, request.quantity));
    eventCardQuery<{ alternatives: Alternative[]; message: string }>(eventId, 'equipment', 'alternatives', {
      equipmentId: request.equipmentId, categoryId: request.categoryId,
    })
      .then((reply) => { if (active) setResult({ alternatives: reply.alternatives || [], message: reply.message || '' }); })
      .catch((cause) => { if (active) setError(cause?.message || 'Błąd podczas szukania alternatyw'); });
    return () => { active = false; };
  }, [request, eventId]);

  const choose = async (alternative: Alternative) => {
    if (saving) return;
    setSaving(true);
    try {
      await onReplace(alternative.id, quantity);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      visible={Boolean(request)}
      title="Wybierz alternatywny sprzęt"
      subtitle={request ? `Zastępujesz: ${request.oldName}${request.deficit ? ` (brakuje ${request.deficit} szt.)` : ''}` : undefined}
      width={640}
      onClose={() => { if (!saving) onClose(); }}
      footer={<TouchableOpacity onPress={onClose} disabled={saving} style={kit.secondary}><Text style={kit.secondaryText}>Anuluj</Text></TouchableOpacity>}
    >
      <View style={styles.quantityRow}>
        <Text style={styles.name}>Ilość:</Text>
        <View style={styles.stepper}>
          <TouchableOpacity onPress={() => setQuantity((value) => Math.max(1, value - 1))} disabled={quantity <= 1} style={[styles.stepButton, quantity <= 1 && styles.disabled]}
            accessibilityRole="button" accessibilityLabel="Mniej">
            <Feather name="minus" size={16} color={colors.text.primary} />
          </TouchableOpacity>
          <Text style={styles.stepValue}>{quantity} szt.</Text>
          <TouchableOpacity onPress={() => setQuantity((value) => value + 1)} style={styles.stepButton} accessibilityRole="button" accessibilityLabel="Więcej">
            <Feather name="plus" size={16} color={colors.text.primary} />
          </TouchableOpacity>
        </View>
      </View>
      {result ? (
        result.alternatives.length === 0 ? <Text style={styles.muted}>Brak dostępnych alternatyw.</Text> : (
          <>
            {result.message ? <Text style={styles.muted}>{result.message}</Text> : null}
            {result.alternatives.map((alternative) => {
              const inTerm = Math.trunc(num(alternative.availableInTerm));
              const available = inTerm >= quantity;
              return (
                <View key={alternative.id} style={[styles.catalogRow, !available && styles.unavailable]}>
                  {alternative.thumbnail ? <Image source={{ uri: alternative.thumbnail }} style={styles.thumbSmall} /> : (
                    <View style={[styles.thumbSmall, styles.thumbEmpty]}><Feather name="package" size={15} color={colors.primary.gold} /></View>
                  )}
                  <View style={styles.flex}>
                    <Text style={styles.name} numberOfLines={1}>{alternative.name}</Text>
                    {alternative.brand || alternative.model ? <Text style={styles.muted} numberOfLines={1}>{[alternative.brand, alternative.model].filter(Boolean).join(' • ')}</Text> : null}
                    <Text style={[styles.available, inTerm <= 0 && { color: tone('#f87171') }]}>Dostępne w terminie: {inTerm} szt. · ogółem {Math.trunc(num(alternative.total))} szt.</Text>
                  </View>
                  <SmallButton label={available ? 'Wybierz' : 'Niedostępne'} icon="check" primary={available} disabled={!available || saving} onPress={() => void choose(alternative)} />
                </View>
              );
            })}
          </>
        )
      ) : error ? <Text style={styles.errorText}>{error}</Text> : (
        <View style={styles.loading}><ActivityIndicator color={colors.primary.gold} /><Text style={styles.muted}>Szukanie alternatyw…</Text></View>
      )}
    </Sheet>
  );
}

/** „Kto rezerwuje w tym terminie?” — rezerwacje w innych eventach nakładających się z terminem, z autorem do kontaktu. */
function ReservationsSheet({ eventId, request, onClose }: { eventId: string; request: ReservationsRequest | null; onClose: () => void }) {
  type Reservation = {
    eventId: string; name: string; quantity: number; start: string | null; end: string | null;
    author: { name: string; email: string | null; phone: string | null } | null;
  };
  const [result, setResult] = useState<{ reservations: Reservation[]; hiddenQuantity: number } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!request) return;
    let active = true;
    setResult(null);
    setError('');
    eventCardQuery<{ reservations: Reservation[]; hiddenQuantity: number }>(eventId, 'equipment', 'reservations', { kind: request.kind, id: request.id })
      .then((reply) => { if (active) setResult({ reservations: reply.reservations || [], hiddenQuantity: num(reply.hiddenQuantity) }); })
      .catch((cause) => { if (active) setError(cause?.message || 'Nie udało się sprawdzić rezerwacji.'); });
    return () => { active = false; };
  }, [request, eventId]);

  return (
    <Sheet
      visible={Boolean(request)}
      title="Kto rezerwuje w tym terminie?"
      subtitle={request?.name}
      width={600}
      onClose={onClose}
      footer={<TouchableOpacity onPress={onClose} style={kit.secondary}><Text style={kit.secondaryText}>Zamknij</Text></TouchableOpacity>}
    >
      {result ? (
        <>
          {result.reservations.length === 0 && result.hiddenQuantity <= 0 ? <Text style={styles.muted}>Nikt inny nie rezerwuje tej pozycji w terminie eventu.</Text> : null}
          {result.reservations.map((reservation) => (
            <View key={reservation.eventId} style={styles.reservation}>
              <View style={styles.conflictsHeader}>
                <Text style={[styles.name, styles.flex]} numberOfLines={2}>{reservation.name}</Text>
                <Text style={styles.quantity}>{Math.trunc(num(reservation.quantity))} szt.</Text>
              </View>
              <Text style={styles.muted}>{[dateTime(reservation.start), dateTime(reservation.end)].filter(Boolean).join(' – ')}</Text>
              {reservation.author ? (
                <View style={styles.authorRow}>
                  <Feather name="user" size={13} color={colors.text.tertiary} />
                  <Text style={[styles.muted, styles.flex]}>{reservation.author.name}</Text>
                  {reservation.author.phone ? (
                    <TouchableOpacity onPress={() => void Linking.openURL(`tel:${reservation.author?.phone?.replace(/[^\d+]/g, '')}`)} style={styles.iconButton}
                      accessibilityRole="button" accessibilityLabel={`Zadzwoń: ${reservation.author.name}`}>
                      <Feather name="phone" size={16} color={colors.primary.gold} />
                    </TouchableOpacity>
                  ) : null}
                  {reservation.author.email ? (
                    <TouchableOpacity onPress={() => void Linking.openURL(`mailto:${reservation.author?.email}`)} style={styles.iconButton}
                      accessibilityRole="button" accessibilityLabel={`Napisz: ${reservation.author.name}`}>
                      <Feather name="mail" size={16} color={colors.primary.gold} />
                    </TouchableOpacity>
                  ) : null}
                </View>
              ) : null}
            </View>
          ))}
          {result.hiddenQuantity > 0 ? <Text style={styles.muted}>Jeszcze {Math.trunc(result.hiddenQuantity)} szt. w eventach poza Twoim zakresem widoczności.</Text> : null}
        </>
      ) : error ? <Text style={styles.errorText}>{error}</Text> : (
        <View style={styles.loading}><ActivityIndicator color={colors.primary.gold} /><Text style={styles.muted}>Sprawdzanie rezerwacji…</Text></View>
      )}
    </Sheet>
  );
}

/** „Dodaj sprzęt” (`AddEquipmentModal`): sprzęt i zestawy dostępne w terminie eventu, wybór ilości w granicach „do dodania”. */
function EquipmentCatalogSheet({
  eventId,
  visible,
  onClose,
  onAdd,
}: {
  eventId: string;
  visible: boolean;
  onClose: () => void;
  onAdd: (items: Array<{ id: string; type: 'item' | 'kit'; quantity: number }>) => Promise<boolean>;
}) {
  const [entries, setEntries] = useState<CatalogEntry[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [kind, setKind] = useState<'all' | 'item' | 'kit'>('all');
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setEntries(null);
    setLoadError('');
    setQuery('');
    setCategory(null);
    setKind('all');
    setPicked({});
    eventCardQuery<{ items: any[]; kits: any[] }>(eventId, 'equipment', 'catalog')
      .then((reply) => {
        if (!active) return;
        const map = (row: any, entryKind: 'item' | 'kit'): CatalogEntry => ({
          id: String(row.id),
          kind: entryKind,
          name: String(row.name || (entryKind === 'kit' ? 'Zestaw' : 'Sprzęt')),
          brand: row.brand || '',
          model: row.model || '',
          description: row.description || '',
          category: String(row.category || ''),
          mainCategory: row.mainCategory || row.category || null,
          thumbnail: row.thumbnail || null,
          total: num(row.total),
          availableInTerm: num(row.availableInTerm),
          maxAdd: num(row.maxAdd),
        });
        setEntries([
          ...(reply.items || []).map((row) => map(row, 'item')),
          ...(reply.kits || []).map((row) => map(row, 'kit')).filter((row) => row.maxAdd > 0),
        ].sort((a, b) => a.name.localeCompare(b.name, 'pl')));
      })
      .catch((cause) => {
        if (active) setLoadError(cause?.message || 'Nie udało się wczytać katalogu sprzętu.');
      });
    return () => {
      active = false;
    };
  }, [visible, eventId]);

  const categories = useMemo(() => Array.from(new Set((entries || []).map((entry) => entry.mainCategory).filter(Boolean) as string[])).sort((a, b) => a.localeCompare(b, 'pl')), [entries]);
  const filtered = useMemo(() => {
    const phrase = query.trim().toLocaleLowerCase('pl-PL');
    return (entries || []).filter((entry) =>
      (kind === 'all' || entry.kind === kind)
      && (!category || entry.mainCategory === category)
      && (!phrase || [entry.name, entry.brand, entry.model, entry.category].some((value) => (value || '').toLocaleLowerCase('pl-PL').includes(phrase))));
  }, [entries, query, category, kind]);
  const shown = filtered.slice(0, 150);
  const chosen = Object.entries(picked).filter(([, quantity]) => quantity > 0);

  const setQuantity = (entry: CatalogEntry, quantity: number) => {
    const key = `${entry.kind}:${entry.id}`;
    setPicked((current) => ({ ...current, [key]: Math.max(0, Math.min(entry.maxAdd, quantity)) }));
  };

  const submit = async () => {
    if (!chosen.length || saving) return;
    setSaving(true);
    try {
      await onAdd(chosen.map(([key, quantity]) => {
        const [type, id] = key.split(':') as ['item' | 'kit', string];
        return { id, type, quantity };
      }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      visible={visible}
      title="Dodaj sprzęt"
      subtitle="Sprzęt i zestawy dostępne w terminie eventu"
      width={760}
      onClose={() => { if (!saving) onClose(); }}
      footer={<SheetActions onCancel={onClose} onConfirm={() => void submit()} label={chosen.length ? `Dodaj (${chosen.length})` : 'Dodaj'} disabled={!chosen.length} saving={saving} />}
    >
      <View style={styles.search}>
        <Feather name="search" size={16} color={colors.text.tertiary} />
        <TextInput value={query} onChangeText={setQuery} placeholder="Szukaj po nazwie, marce, modelu…" placeholderTextColor={colors.text.tertiary} style={styles.searchInput} autoCorrect={false} />
      </View>
      <View style={kit.wrap}>
        <Chip label="Wszystko" active={kind === 'all'} onPress={() => setKind('all')} />
        <Chip label="Sprzęt" active={kind === 'item'} onPress={() => setKind('item')} />
        <Chip label="Zestawy" active={kind === 'kit'} onPress={() => setKind('kit')} />
      </View>
      {categories.length > 1 ? (
        <View style={kit.wrap}>
          <Chip label="Wszystkie kategorie" active={!category} onPress={() => setCategory(null)} />
          {categories.map((name) => <Chip key={name} label={name} active={category === name} onPress={() => setCategory(category === name ? null : name)} />)}
        </View>
      ) : null}
      {!entries ? (
        loadError ? <Text style={styles.errorText}>{loadError}</Text> : <View style={styles.loading}><ActivityIndicator color={colors.primary.gold} /><Text style={styles.muted}>Sprawdzanie dostępności w terminie…</Text></View>
      ) : filtered.length === 0 ? (
        <Text style={styles.muted}>Brak dostępnego sprzętu dla tych filtrów.</Text>
      ) : (
        <>
          {shown.map((entry) => {
            const key = `${entry.kind}:${entry.id}`;
            const quantity = picked[key] ?? 0;
            return (
              <View key={key} style={[styles.catalogRow, quantity > 0 && styles.catalogRowActive]}>
                {entry.thumbnail ? <Image source={{ uri: entry.thumbnail }} style={styles.thumbSmall} /> : (
                  <View style={[styles.thumbSmall, styles.thumbEmpty]}><Feather name={entry.kind === 'kit' ? 'box' : 'package'} size={15} color={colors.primary.gold} /></View>
                )}
                <View style={styles.flex}>
                  <Text style={styles.name} numberOfLines={1}>{entry.name}</Text>
                  <Text style={styles.muted} numberOfLines={1}>
                    {[entry.kind === 'kit' ? 'Zestaw' : [entry.brand, entry.model].filter(Boolean).join(' '), entry.category].filter(Boolean).join(' · ')}
                  </Text>
                  <Text style={styles.available}>Do dodania: {entry.maxAdd} z {entry.availableInTerm} dostępnych w terminie</Text>
                </View>
                <View style={styles.stepper}>
                  <TouchableOpacity onPress={() => setQuantity(entry, quantity - 1)} disabled={quantity <= 0} style={[styles.stepButton, quantity <= 0 && styles.disabled]}
                    accessibilityRole="button" accessibilityLabel={`Mniej: ${entry.name}`}>
                    <Feather name="minus" size={16} color={colors.text.primary} />
                  </TouchableOpacity>
                  <Text style={styles.stepValue}>{quantity}</Text>
                  <TouchableOpacity onPress={() => setQuantity(entry, quantity + 1)} disabled={quantity >= entry.maxAdd} style={[styles.stepButton, quantity >= entry.maxAdd && styles.disabled]}
                    accessibilityRole="button" accessibilityLabel={`Więcej: ${entry.name}`}>
                    <Feather name="plus" size={16} color={colors.text.primary} />
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}
          {filtered.length > shown.length ? <Text style={styles.muted}>Pokazano {shown.length} z {filtered.length} — zawęź wyszukiwanie.</Text> : null}
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  disabled: { opacity: 0.35 },
  container: { padding: spacing.md, gap: 12 },
  centered: { padding: 40, alignItems: 'center', gap: 10 },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  headerText: { flex: 1, minWidth: 200 },
  heading: { fontFamily: 'MBFAtom', textTransform: 'uppercase', fontSize: 16, fontWeight: '400', color: colors.text.primary },
  description: { marginTop: 4, fontSize: 12, color: colors.text.tertiary },
  muted: { color: colors.text.tertiary, fontSize: 12 },
  link: { color: colors.primary.gold, paddingVertical: 8 },
  errorText: { color: colors.status.error, fontSize: 13 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10, backgroundColor: colors.primary.gold + '14' },
  bannerWarn: { backgroundColor: 'rgba(251,191,36,0.12)' },
  bannerError: { backgroundColor: 'rgba(239,68,68,0.12)' },
  bannerOk: { backgroundColor: 'rgba(34,197,94,0.12)' },
  bannerText: { flex: 1, color: colors.text.primary, fontSize: 13 },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, minHeight: 44, borderRadius: 12,
    backgroundColor: colors.background.secondary, borderWidth: 1, borderColor: colors.border.default,
  },
  searchInput: { flex: 1, color: colors.text.primary, fontSize: 14, paddingVertical: 8 },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 40 },
  grid: { gap: 10 },
  gridTwo: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  card: { padding: 12, gap: 8, borderRadius: 12, borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.background.secondary },
  cardHalf: { width: '49.3%' },
  cardRemoved: { opacity: 0.6 },
  cardShortage: { borderColor: 'rgba(239,68,68,0.6)' },
  cardTop: { flexDirection: 'row', gap: 10 },
  thumb: { width: 48, height: 48, borderRadius: 8, backgroundColor: colors.background.tertiary },
  thumbSmall: { width: 38, height: 38, borderRadius: 7, backgroundColor: colors.background.tertiary },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center' },
  name: { color: colors.text.primary, fontSize: 14, fontWeight: '600' },
  removedText: { textDecorationLine: 'line-through' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 4 },
  badge: { fontSize: 10, fontWeight: '700', color: colors.primary.gold, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: colors.primary.gold + '1f', overflow: 'hidden' },
  badgeBlue: { color: tone('#60a5fa'), backgroundColor: 'rgba(59,130,246,0.15)' },
  badgeGreen: { color: tone('#86efac'), backgroundColor: 'rgba(34,197,94,0.15)' },
  badgeMuted: { color: colors.text.tertiary, backgroundColor: glow(0.08) },
  badgeRed: { color: tone('#fca5a5'), backgroundColor: 'rgba(239,68,68,0.15)' },
  notes: { color: colors.text.secondary, fontSize: 12, fontStyle: 'italic' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  stepButton: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background.tertiary },
  stepValue: { minWidth: 56, textAlign: 'center', color: colors.text.primary, fontSize: 14, fontWeight: '600' },
  quantity: { color: colors.text.primary, fontSize: 14, fontWeight: '600' },
  iconButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19 },
  kitParts: { gap: 3, paddingLeft: 58 },
  kitPart: { color: colors.text.secondary, fontSize: 12 },
  section: { gap: 4, padding: 12, borderRadius: 12, backgroundColor: colors.background.secondary },
  sectionTitle: { color: colors.text.secondary, fontSize: 11, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase' },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12 },
  catalogRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, borderRadius: 10 },
  catalogRowActive: { backgroundColor: colors.primary.gold + '14' },
  available: { color: tone('#86efac'), fontSize: 11, marginTop: 1 },
  decisions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  conflicts: { borderWidth: 1, borderColor: 'rgba(239,68,68,0.45)' },
  conflictsHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  conflictRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: 4 },
  menuText: { color: colors.text.primary, fontSize: 15 },
  quantityRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  unavailable: { backgroundColor: 'rgba(239,68,68,0.06)' },
  reservation: { gap: 4, padding: 10, borderRadius: 10, backgroundColor: colors.background.secondary },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  busy: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)' },
  busyCard: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 16, borderRadius: 14, backgroundColor: colors.background.elevated },
});
