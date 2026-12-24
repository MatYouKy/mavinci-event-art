import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors, ink, spacing, typography } from '../../theme';
import {
  addChecklistItem, checklistProgress, deleteChecklistItem, loadTaskChecklist, renameChecklistItem, setChecklistItemDone,
  type ChecklistDraft, type ChecklistItem,
} from '../../lib/tasksBoard';

/*
 * Lista kontrolna zadania (u536, jak w CRM i na Macu): punkty do odhaczenia z jednym poziomem podpunktów.
 *  - `ChecklistEditor` — w formularzu zadania (nowe i edycja): wpisujesz punkty, „Enter” dodaje kolejny, strzałka robi z punktu
 *    podpunkt poprzedniego (albo z powrotem punkt główny), krzyżyk usuwa. Zapis razem z zadaniem (`saveTaskChecklist`).
 *  - `TaskChecklistCard` — na karcie zadania: odhaczanie jednym stuknięciem, dodawanie punktów i podpunktów, zmiana treści
 *    (stuknij tekst) i usuwanie — każda zmiana od razu na serwerze, więc dwie osoby mogą odhaczać jednocześnie.
 */

let draftSeq = 0;
const newKey = () => `new-${Date.now().toString(36)}-${(draftSeq += 1)}`;
const emptyDraft = (): ChecklistDraft => ({ key: newKey(), id: null, content: '', done: false, children: [] });

function Checkbox({ checked, onPress, disabled, small }: { checked: boolean; onPress?: () => void; disabled?: boolean; small?: boolean }) {
  const size = small ? 20 : 22;
  return (
    <TouchableOpacity onPress={onPress} disabled={disabled || !onPress} hitSlop={8} accessibilityRole="checkbox" accessibilityState={{ checked, disabled }}
      style={[styles.box, { width: size, height: size, borderRadius: small ? 5 : 6 }, checked && styles.boxChecked]}>
      {checked ? <Feather name="check" size={small ? 13 : 15} color={colors.background.primary} /> : null}
    </TouchableOpacity>
  );
}

function Progress({ done, total }: { done: number; total: number }) {
  if (!total) return null;
  const ratio = done / total;
  return (
    <View style={styles.progressRow}>
      <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${Math.round(ratio * 100)}%` }]} /></View>
      <Text style={[styles.progressText, done === total && { color: colors.status.success }]}>{done}/{total}</Text>
    </View>
  );
}

// MARK: Formularz zadania

type Path = { index: number; child?: number };

export function ChecklistEditor({ value, onChange, disabled }: { value: ChecklistDraft[]; onChange: (next: ChecklistDraft[]) => void; disabled?: boolean }) {
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const all = value.flatMap((item) => [item, ...item.children]);
  const done = all.filter((item) => item.done && item.content.trim()).length;
  const total = all.filter((item) => item.content.trim()).length;

  const update = (path: Path, change: Partial<ChecklistDraft>) => onChange(value.map((item, index) => {
    if (index !== path.index) return item;
    if (path.child === undefined) return { ...item, ...change };
    return { ...item, children: item.children.map((child, childIndex) => (childIndex === path.child ? { ...child, ...change } : child)) };
  }));

  const remove = (path: Path) => onChange(path.child === undefined
    ? value.filter((_, index) => index !== path.index)
    : value.map((item, index) => (index === path.index ? { ...item, children: item.children.filter((_, childIndex) => childIndex !== path.child) } : item)));

  /** Nowy punkt za wskazanym (ten sam poziom); bez ścieżki — na końcu listy. */
  const addAfter = (path?: Path) => {
    const draft = emptyDraft();
    setFocusKey(draft.key);
    if (!path) { onChange([...value, draft]); return; }
    if (path.child === undefined) { onChange([...value.slice(0, path.index + 1), draft, ...value.slice(path.index + 1)]); return; }
    onChange(value.map((item, index) => {
      if (index !== path.index) return item;
      const children = [...item.children];
      children.splice((path.child as number) + 1, 0, draft);
      return { ...item, children };
    }));
  };

  /** Punkt główny → podpunkt poprzedniego punktu (razem z jego podpunktami tylko, gdy ich nie ma); podpunkt → punkt główny. */
  const indent = (path: Path) => {
    if (path.child === undefined) {
      if (path.index === 0) return;
      const item = value[path.index];
      if (item.children.length) { Alert.alert('Podpunkty', 'Punkt z podpunktami nie może stać się podpunktem — najpierw przenieś jego podpunkty.'); return; }
      const next = value.filter((_, index) => index !== path.index);
      next[path.index - 1] = { ...next[path.index - 1], children: [...next[path.index - 1].children, { ...item, children: [] }] };
      onChange(next);
      return;
    }
    const parent = value[path.index];
    const child = parent.children[path.child];
    // Podpunkt wraca jako punkt główny zaraz po swoim punkcie; podpunkty pod nim przechodzą razem z nim.
    const before = parent.children.slice(0, path.child);
    const after = parent.children.slice(path.child + 1);
    const next = [...value];
    next.splice(path.index, 1, { ...parent, children: before }, { ...child, children: after });
    onChange(next);
  };

  const row = (item: ChecklistDraft, path: Path) => (
    <View key={item.key} style={[styles.row, path.child !== undefined && styles.childRow]}>
      <Checkbox checked={item.done} small={path.child !== undefined} disabled={disabled} onPress={() => update(path, { done: !item.done })} />
      <TextInput
        value={item.content}
        onChangeText={(content) => update(path, { content })}
        editable={!disabled}
        autoFocus={focusKey === item.key}
        placeholder={path.child === undefined ? 'Punkt do zrobienia' : 'Podpunkt'}
        placeholderTextColor={ink(0.35)}
        style={[styles.input, item.done && styles.doneText]}
        returnKeyType="next"
        blurOnSubmit={false}
        onSubmitEditing={() => { if (item.content.trim()) addAfter(path); }}
        maxLength={500}
        accessibilityLabel={path.child === undefined ? 'Punkt listy' : 'Podpunkt listy'}
      />
      {!disabled && (path.child !== undefined || path.index > 0) ? (
        <TouchableOpacity onPress={() => indent(path)} hitSlop={6} style={styles.iconButton} accessibilityRole="button"
          accessibilityLabel={path.child === undefined ? 'Zrób podpunktem poprzedniego punktu' : 'Zrób punktem głównym'}>
          <Feather name={path.child === undefined ? 'corner-down-right' : 'corner-up-left'} size={16} color={colors.text.tertiary} />
        </TouchableOpacity>
      ) : null}
      {!disabled ? (
        <TouchableOpacity onPress={() => remove(path)} hitSlop={6} style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Usuń punkt">
          <Feather name="x" size={16} color={colors.text.tertiary} />
        </TouchableOpacity>
      ) : null}
    </View>
  );

  return (
    <View style={styles.wrap}>
      <Progress done={done} total={total} />
      {value.map((item, index) => (
        <View key={item.key}>
          {row(item, { index })}
          {item.children.map((child, childIndex) => row(child, { index, child: childIndex }))}
          {!disabled && item.content.trim() ? (
            <TouchableOpacity onPress={() => {
              const draft = emptyDraft();
              setFocusKey(draft.key);
              onChange(value.map((entry, entryIndex) => (entryIndex === index ? { ...entry, children: [...entry.children, draft] } : entry)));
            }} style={styles.addSub} accessibilityRole="button">
              <Feather name="plus" size={13} color={colors.text.tertiary} />
              <Text style={styles.addSubText}>Podpunkt</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ))}
      {!disabled ? (
        <TouchableOpacity onPress={() => addAfter()} style={styles.add} accessibilityRole="button">
          <Feather name="plus" size={16} color={colors.primary.gold} />
          <Text style={styles.addText}>{value.length ? 'Dodaj punkt' : 'Dodaj listę do odhaczenia'}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

// MARK: Karta zadania

export function TaskChecklistCard({ taskId, onChanged, onError, cardStyle, titleStyle }: {
  taskId: string;
  /** Po każdej zmianie — np. odświeżenie tablicy (postęp na karcie). */
  onChanged?: (progress: { done: number; total: number }) => void;
  onError?: (message: string) => void;
  cardStyle?: object;
  titleStyle?: object;
}) {
  const [items, setItems] = useState<ChecklistItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<{ parentId: string | null; text: string } | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const alive = useRef(true);

  const fail = useCallback((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Nie udało się zapisać listy.';
    if (onError) onError(message); else Alert.alert('Lista do odhaczenia', message);
  }, [onError]);

  const apply = useCallback((next: ChecklistItem[]) => {
    if (!alive.current) return;
    setItems(next);
    onChanged?.(checklistProgress(next));
  }, [onChanged]);

  useEffect(() => {
    alive.current = true;
    loadTaskChecklist(taskId).then((list) => { if (alive.current) setItems(list); }).catch(() => { if (alive.current) setItems([]); });
    return () => { alive.current = false; };
  }, [taskId]);

  const run = async (action: () => Promise<ChecklistItem[]>) => {
    setBusy(true);
    try { apply(await action()); } catch (error) { fail(error); } finally { if (alive.current) setBusy(false); }
  };

  const toggle = (item: ChecklistItem) => {
    // Od razu na ekranie, serwer potwierdza (i odhacza podpunkty / punkt główny).
    setItems((current) => current?.map((entry) => (entry.id === item.id
      ? { ...entry, done: !item.done, children: entry.children.map((child) => ({ ...child, done: !item.done })) }
      : { ...entry, children: entry.children.map((child) => (child.id === item.id ? { ...child, done: !item.done } : child)) })) ?? null);
    void run(() => setChecklistItemDone(taskId, item.id, !item.done));
  };

  const submitAdd = () => {
    const text = adding?.text.trim();
    const parentId = adding?.parentId ?? null;
    if (!text) { setAdding(null); return; }
    setAdding({ parentId, text: '' });
    void run(() => addChecklistItem(taskId, text, parentId));
  };

  const submitEdit = (item: ChecklistItem) => {
    const text = editing?.text.trim() ?? '';
    setEditing(null);
    if (!text) { confirmDelete(item); return; }
    if (text !== item.content) void run(() => renameChecklistItem(taskId, item.id, text));
  };

  const confirmDelete = (item: ChecklistItem) => Alert.alert('Usunąć punkt?', item.children.length
    ? `„${item.content}” razem z podpunktami (${item.children.length}).`
    : `„${item.content}”`, [
    { text: 'Anuluj', style: 'cancel' },
    { text: 'Usuń', style: 'destructive', onPress: () => void run(() => deleteChecklistItem(taskId, item.id)) },
  ]);

  const progress = useMemo(() => checklistProgress(items || []), [items]);

  const addInput = (parentId: string | null) => (
    <View style={[styles.row, parentId ? styles.childRow : null]}>
      <Feather name="plus" size={16} color={colors.primary.gold} style={styles.addIcon} />
      <TextInput
        value={adding?.text ?? ''}
        onChangeText={(text) => setAdding({ parentId, text })}
        autoFocus
        placeholder={parentId ? 'Nowy podpunkt' : 'Nowy punkt'}
        placeholderTextColor={ink(0.35)}
        style={styles.input}
        returnKeyType="done"
        blurOnSubmit={false}
        onSubmitEditing={submitAdd}
        onBlur={() => { if (!adding?.text.trim()) setAdding(null); }}
        maxLength={500}
      />
      <TouchableOpacity onPress={submitAdd} hitSlop={6} style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Dodaj">
        <Feather name="check" size={18} color={colors.primary.gold} />
      </TouchableOpacity>
    </View>
  );

  const line = (item: ChecklistItem, child: boolean) => (
    <View key={item.id} style={[styles.row, child && styles.childRow]}>
      <Checkbox checked={item.done} small={child} onPress={() => toggle(item)} />
      {editing?.id === item.id ? (
        <TextInput
          value={editing.text}
          onChangeText={(text) => setEditing({ id: item.id, text })}
          autoFocus
          style={styles.input}
          returnKeyType="done"
          onSubmitEditing={() => submitEdit(item)}
          onBlur={() => submitEdit(item)}
          maxLength={500}
        />
      ) : (
        <TouchableOpacity style={styles.textButton} onPress={() => setEditing({ id: item.id, text: item.content })} onLongPress={() => confirmDelete(item)}
          accessibilityRole="button" accessibilityHint="Stuknij, aby zmienić treść; przytrzymaj, aby usunąć">
          <Text style={[styles.text, child && styles.childText, item.done && styles.doneText]}>{item.content}</Text>
          {item.done && item.doneByName ? <Text style={styles.meta}>{item.doneByName}</Text> : null}
        </TouchableOpacity>
      )}
      {!child && editing?.id !== item.id ? (
        <TouchableOpacity onPress={() => setAdding({ parentId: item.id, text: '' })} hitSlop={6} style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Dodaj podpunkt">
          <Feather name="corner-down-right" size={15} color={colors.text.tertiary} />
        </TouchableOpacity>
      ) : null}
      {editing?.id === item.id ? (
        <TouchableOpacity onPress={() => { setEditing(null); confirmDelete(item); }} hitSlop={6} style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Usuń punkt">
          <Feather name="trash-2" size={15} color={colors.status.error} />
        </TouchableOpacity>
      ) : null}
    </View>
  );

  return (
    <View style={cardStyle}>
      <View style={styles.header}>
        <Text style={[titleStyle, styles.headerTitle]}>Do odhaczenia</Text>
        {busy ? <ActivityIndicator size="small" color={colors.primary.gold} /> : null}
      </View>
      {items === null ? (
        <ActivityIndicator color={colors.primary.gold} />
      ) : (
        <View style={styles.wrap}>
          <Progress done={progress.done} total={progress.total} />
          {items.map((item) => (
            <View key={item.id}>
              {line(item, false)}
              {item.children.map((child) => line(child, true))}
              {adding?.parentId === item.id ? addInput(item.id) : null}
            </View>
          ))}
          {adding && adding.parentId === null ? addInput(null) : (
            <TouchableOpacity onPress={() => setAdding({ parentId: null, text: '' })} style={styles.add} accessibilityRole="button">
              <Feather name="plus" size={16} color={colors.primary.gold} />
              <Text style={styles.addText}>{items.length ? 'Dodaj punkt' : 'Dodaj listę do odhaczenia'}</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 4 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerTitle: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 40 },
  childRow: { paddingLeft: 30 },
  box: { borderWidth: 1.5, borderColor: ink(0.35), alignItems: 'center', justifyContent: 'center' },
  boxChecked: { backgroundColor: colors.primary.gold, borderColor: colors.primary.gold },
  input: {
    flex: 1, minHeight: 38, paddingHorizontal: spacing.sm, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: ink(0.12),
    color: colors.text.primary, fontSize: typography.fontSizes.md, backgroundColor: colors.background.tertiary,
  },
  textButton: { flex: 1, paddingVertical: 8 },
  text: { fontSize: typography.fontSizes.md, color: colors.text.primary, lineHeight: 21 },
  childText: { fontSize: typography.fontSizes.sm },
  doneText: { color: colors.text.tertiary, textDecorationLine: 'line-through' },
  meta: { fontSize: typography.fontSizes.xs, color: colors.text.tertiary, marginTop: 1 },
  iconButton: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  addIcon: { width: 22, textAlign: 'center' },
  add: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  addText: { color: colors.primary.gold, fontSize: typography.fontSizes.sm },
  addSub: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 30, paddingVertical: 4 },
  addSubText: { color: colors.text.tertiary, fontSize: typography.fontSizes.xs },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: 4 },
  progressTrack: { flex: 1, height: 5, borderRadius: 3, backgroundColor: ink(0.1), overflow: 'hidden' },
  progressFill: { height: 5, borderRadius: 3, backgroundColor: colors.primary.gold },
  progressText: { fontSize: typography.fontSizes.xs, color: colors.text.secondary, minWidth: 34, textAlign: 'right' },
});

