import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { mavinciLink } from '../../lib/mavinciLink';
import { Feather } from '@expo/vector-icons';
import { borderRadius, colors, spacing } from '../../theme';
import type { QuizLinkState } from './linkTypes';

const TEAL = '#5eead4';

type Declaration = NonNullable<QuizLinkState['declaration']>;

/**
 * Deklaracja stolików na tablecie — to samo co w panelu prowadzącego: nazwa drużyny przy bieżącym stoliku,
 * piloty przy każdym stoliku (× usuń, + dopisz numer — pilot z innego stolika zostaje przeniesiony),
 * piloty „bez stolika” (dotknięcie dopisuje do bieżącego) i przejście między stolikami.
 */
/** Nazwy stolików poza deklaracją (w trakcie quizu): zmiana przenosi drużynę razem z punktami. */
export function TableNamesCard({ tables, send }: {
  tables: NonNullable<QuizLinkState['tables']>;
  send: (action: string, payload?: Record<string, unknown>) => void;
}) {
  return <View style={styles.card}>
    <Text style={styles.label}>STOLIKI · NAZWY DRUŻYN</Text>
    <View style={styles.tables}>
      {tables.map((table) => <View key={table.index} style={styles.table}>
        <View style={styles.tableHead}>
          <Text style={styles.tableName} numberOfLines={1}>{table.defaultName}</Text>
          <Text style={styles.tableCount}>{table.members}</Text>
        </View>
        <NameField
          value={table.customName}
          placeholder={`Nazwa drużyny (${table.defaultName})`}
          onCommit={(name) => mavinciLink.command('quiz', 'table-rename', { index: table.index, name })}
        />
      </View>)}
    </View>
  </View>;
}

export function DeclarationEditor({ declaration, send }: {
  declaration: Declaration;
  send: (action: string, payload?: Record<string, unknown>) => void;
}) {
  const op = (payload: Record<string, unknown>) => send('declaration', payload);
  const tables = declaration.tables || [];
  const current = tables.find((table) => table.active) || tables[declaration.index];
  const unassigned = declaration.unassignedPilots || [];

  return <View style={styles.card}>
    <Text style={styles.title}>Deklaracja stolików — {declaration.name} ({declaration.index + 1}/{declaration.total})</Text>

    {/* Wszystkie stoliki w jednym pasku: nazwa i liczba osób; dotknięcie przechodzi do stolika. */}
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
      {tables.map((table) => <TouchableOpacity
        key={table.index}
        style={[styles.stripItem, table.active && styles.stripItemActive]}
        onPress={() => { if (!table.active) op({ op: 'goto', index: table.index }); }}
        accessibilityLabel={`${table.name}, ${table.members.length} osób`}
      >
        <Text style={[styles.stripNo, table.active && styles.stripActiveText]}>{table.index + 1}</Text>
        <Text style={[styles.stripName, table.active && styles.stripActiveText]} numberOfLines={1}>{table.name}</Text>
        <Text style={[styles.stripCount, table.active && styles.stripActiveText]}>{table.members.length}</Text>
      </TouchableOpacity>)}
    </ScrollView>

    {current && <View style={styles.currentCard}>
      <View style={styles.tableHead}>
        <Text style={styles.currentTitle} numberOfLines={1}>{current.defaultName}</Text>
        <Text style={styles.currentCount}>{current.members.length} {current.members.length === 1 ? 'osoba' : 'osób'}</Text>
      </View>
      <NameField
        key={current.index}
        label={`Nazwa drużyny przy ${current.defaultName}`}
        value={current.customName}
        placeholder={`np. Rekiny — puste: ${current.defaultName}`}
        big
        onCommit={(name) => mavinciLink.command('quiz', 'declaration', { op: 'rename', index: current.index, name })}
      />
      <Text style={styles.info}>Osoby przy stoliku naciskają dowolny przycisk pilota i pojawiają się tutaj. Pilot przypisany do stolika nie zgłosi się już do innego.</Text>
      {current.members.length === 0
        ? <Text style={styles.empty}>Czekam na piloty…</Text>
        : <View style={styles.members}>
          {current.members.map((member) => <View key={member.playerId} style={styles.member}>
            <Text style={styles.memberText} numberOfLines={1}>{member.label}</Text>
            <TouchableOpacity onPress={() => op({ op: 'remove', playerId: member.playerId })} hitSlop={8} accessibilityLabel={`Usuń ${member.label} ze stolika`}>
              <Feather name="x" size={18} color={colors.text.tertiary} />
            </TouchableOpacity>
          </View>)}
        </View>}
      <AddPilot onAdd={(pilotId) => op({ op: 'add', index: current.index, pilotId })} />
    </View>}

    <View style={styles.unassigned}>
      <Text style={styles.unassignedTitle}>Bez stolika: {unassigned.length}</Text>
      {unassigned.length > 0 && <Text style={styles.hint}>Dotknij pilota, aby dopisać go do: {declaration.name}</Text>}
      <View style={styles.chips}>
        {unassigned.map((pilot) => <TouchableOpacity key={pilot.playerId} style={styles.chip} onPress={() => op({ op: 'assign', playerId: pilot.playerId })}>
          <Text style={styles.chipText}>{pilot.label}</Text>
        </TouchableOpacity>)}
      </View>
    </View>

    <View style={styles.moveRow}>
      <TouchableOpacity
        style={[styles.move, declaration.index === 0 && styles.disabled]}
        disabled={declaration.index === 0}
        onPress={() => op({ op: 'move', delta: -1 })}
      >
        <Feather name="chevron-left" size={18} color={colors.text.primary} />
        <Text style={styles.moveText}>Poprzedni stolik</Text>
      </TouchableOpacity>
    </View>
  </View>;
}

/** Dopisanie pilota po numerze (pilot z innego stolika zostaje przeniesiony). */
function AddPilot({ onAdd }: { onAdd: (pilotId: number) => void }) {
  const [pilot, setPilot] = useState('');
  const add = () => {
    const pilotId = parseInt(pilot, 10);
    if (!pilotId) return;
    onAdd(pilotId);
    setPilot('');
  };
  return <View style={styles.addRow}>
    <TextInput
      style={styles.addInput}
      value={pilot}
      onChangeText={(text) => setPilot(text.replace(/[^0-9]/g, ''))}
      placeholder="Dopisz nr pilota"
      placeholderTextColor={colors.text.tertiary}
      keyboardType="number-pad"
      returnKeyType="done"
      onSubmitEditing={add}
    />
    <TouchableOpacity style={[styles.addButton, !pilot && styles.disabled]} disabled={!pilot} onPress={add} accessibilityLabel="Dopisz pilota">
      <Feather name="plus" size={20} color={TEAL} />
    </TouchableOpacity>
  </View>;
}

/**
 * Pole nazwy: zapis po zakończeniu edycji. Po zapisie pole trzyma wpisaną nazwę, aż komputer ją potwierdzi
 * (bez mignięcia starej wartości); błąd z komputera (np. nazwa zajęta) pokazuje pod polem i przywraca nazwę.
 */
export function NameField({ label, value, placeholder, onCommit, big }: {
  label?: string; value: string; placeholder: string; onCommit: (name: string) => Promise<unknown> | void; big?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const committed = useRef<string | null>(null);
  useEffect(() => {
    if (pending !== null && value.trim() === pending) setPending(null);
    if (!editing && pending === null) setDraft(value);
  }, [editing, pending, value]);
  // Gdy komputer nie potwierdzi w 4 s — pokaż to, co faktycznie jest na komputerze.
  useEffect(() => {
    if (pending === null) return undefined;
    const timer = setTimeout(() => setPending(null), 4000);
    return () => clearTimeout(timer);
  }, [pending]);
  const commit = () => {
    setEditing(false);
    const name = draft.trim();
    if (name === value.trim() || committed.current === name) return;
    committed.current = name;
    setError(null);
    setPending(name);
    Promise.resolve(onCommit(name))
      .catch((reason) => {
        setPending(null);
        setDraft(value);
        setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => { committed.current = null; });
  };
  return <View style={{ gap: 4 }}>
    {!!label && <Text style={styles.label}>{label}</Text>}
    <TextInput
      style={[styles.name, big && styles.nameBig]}
      value={draft}
      onFocus={() => { setEditing(true); setError(null); }}
      onChangeText={setDraft}
      onBlur={commit}
      onSubmitEditing={commit}
      placeholder={placeholder}
      placeholderTextColor={colors.text.tertiary}
      maxLength={40}
      returnKeyType="done"
    />
    {!!error && <Text style={styles.fieldError}>{error}</Text>}
  </View>;
}

const styles = StyleSheet.create({
  card: { gap: spacing.md, padding: spacing.md, backgroundColor: colors.background.tertiary, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border.default },
  title: { color: TEAL, fontSize: 22, fontWeight: '800' },
  info: { color: colors.text.secondary, fontSize: 13, lineHeight: 19 },
  label: { color: colors.text.tertiary, fontSize: 12, fontWeight: '700' },
  name: { color: colors.text.primary, fontSize: 15, fontWeight: '700', paddingHorizontal: spacing.sm, paddingVertical: 8, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.layer.well },
  nameBig: { fontSize: 20, paddingVertical: 12, borderColor: 'rgba(94,234,212,0.45)' },
  tables: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  strip: { gap: spacing.sm, paddingVertical: 2 },
  stripItem: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: 220, paddingHorizontal: spacing.sm, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.layer.well },
  stripItemActive: { backgroundColor: TEAL, borderColor: TEAL },
  stripNo: { color: colors.text.tertiary, fontSize: 12, fontWeight: '900' },
  stripName: { color: colors.text.primary, fontSize: 13, fontWeight: '800', flexShrink: 1 },
  stripCount: { color: colors.text.tertiary, fontSize: 12, fontWeight: '900' },
  stripActiveText: { color: '#111' },
  currentCard: { gap: spacing.sm, padding: spacing.md, borderRadius: borderRadius.lg, borderWidth: 2, borderColor: TEAL, backgroundColor: colors.layer.well },
  currentTitle: { color: TEAL, fontSize: 20, fontWeight: '900', flexShrink: 1 },
  currentCount: { color: colors.text.primary, fontSize: 16, fontWeight: '900' },
  members: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  fieldError: { color: colors.status.error, fontSize: 13 },
  table: { width: 230, gap: spacing.sm, padding: spacing.sm, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.layer.well },
  tableActive: { borderWidth: 2, borderColor: TEAL },
  tableHead: { flexDirection: 'row', justifyContent: 'space-between' },
  tableName: { color: colors.text.primary, fontSize: 16, fontWeight: '800', flexShrink: 1 },
  tableCount: { color: colors.text.primary, fontSize: 16, fontWeight: '900' },
  empty: { color: colors.text.tertiary, fontSize: 13, fontStyle: 'italic' },
  member: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minWidth: 150, paddingVertical: 8, paddingHorizontal: spacing.sm, borderRadius: borderRadius.md, backgroundColor: colors.layer.veil },
  memberText: { flex: 1, color: colors.text.primary, fontSize: 14 },
  addRow: { flexDirection: 'row', gap: spacing.sm },
  addInput: { flex: 1, color: colors.text.primary, fontSize: 15, paddingHorizontal: spacing.sm, paddingVertical: 8, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.background.tertiary },
  addButton: { width: 44, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.border.default },
  unassigned: { gap: spacing.sm, padding: spacing.md, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: 'rgba(94,234,212,0.45)', backgroundColor: 'rgba(94,234,212,0.06)' },
  unassignedTitle: { color: TEAL, fontSize: 20, fontWeight: '800', textAlign: 'center' },
  hint: { color: colors.text.tertiary, fontSize: 12, textAlign: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'center' },
  chip: { paddingHorizontal: spacing.md, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: TEAL },
  chipText: { color: colors.text.primary, fontSize: 14, fontWeight: '700' },
  moveRow: { flexDirection: 'row' },
  move: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border.default },
  moveText: { color: colors.text.primary, fontWeight: '800' },
  disabled: { opacity: 0.35 },
});
