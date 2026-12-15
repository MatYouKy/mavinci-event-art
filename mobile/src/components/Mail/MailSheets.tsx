import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { borderRadius, colors, ink, spacing, typography } from '../../theme';
import {
  assignMail, createMailTask, linkMailInquiry, mailEmployees, mailInquiries, senderName,
  type MailEmployee, type MailItem,
} from '../../lib/mailApi';
import { Chip, DayField, Label, Segmented, SelectField, SelectList, Sheet, SheetActions, kit, type useNotice } from '../Inquiries/InquiryKit';

/*
 * Okna wiadomości w telefonie — jak menu wiadomości i okna na Macu (`MessageSheets.swift`) i w CRM: menu „Więcej”, przypisanie
 * pracownika, zadanie z wiadomości, powiązanie z istniejącym zapytaniem (cała konwersacja albo ta wiadomość).
 */

type Notice = ReturnType<typeof useNotice>;

export type MenuAction = {
  key: string;
  label: string;
  icon: React.ComponentProps<typeof Feather>['name'];
  danger?: boolean;
  onPress: () => void;
};

/** Informacja w menu (np. przypisanie, zapytanie w lejku) — nad czynnościami. */
export type MenuDetail = {
  key: string;
  icon: React.ComponentProps<typeof Feather>['name'];
  text: string;
};

/** Menu czynności od dołu ekranu (Android pokazuje w `Alert` najwyżej trzy przyciski); `details` — informacje nad czynnościami. */
export function MailMenu({ visible, title, actions, details, onClose }: {
  visible: boolean; title: string; actions: MenuAction[]; details?: MenuDetail[]; onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
      <View style={styles.backdrop}>
        <TouchableOpacity style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Zamknij menu" />
        <View style={[styles.menu, { paddingBottom: insets.bottom + spacing.sm }]}>
          <Text style={styles.menuTitle} numberOfLines={2}>{title}</Text>
          {details?.length ? (
            <View style={styles.menuDetails}>
              {details.map((detail) => (
                <View key={detail.key} style={styles.menuDetail}>
                  <Feather name={detail.icon} size={14} color={colors.text.tertiary} />
                  <Text style={styles.menuDetailText}>{detail.text}</Text>
                </View>
              ))}
            </View>
          ) : null}
          {/* Długie menu (wiele czynności) przewija się — przycisk „Anuluj” zostaje widoczny. */}
          <ScrollView style={{ maxHeight: Math.max(240, height * 0.6) }} bounces={false}>
          {actions.map((action) => (
            <TouchableOpacity
              key={action.key}
              style={styles.menuRow}
              onPress={() => { onClose(); setTimeout(action.onPress, 250); }}
              accessibilityRole="button"
            >
              <Feather name={action.icon} size={18} color={action.danger ? colors.status.error : colors.primary.gold} />
              <Text style={[styles.menuText, action.danger && { color: colors.status.error }]}>{action.label}</Text>
            </TouchableOpacity>
          ))}
          </ScrollView>
          <TouchableOpacity style={[styles.menuRow, styles.menuCancel]} onPress={onClose} accessibilityRole="button">
            <Text style={styles.menuCancelText}>Anuluj</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const fullName = (employee: MailEmployee) => `${employee.name || ''} ${employee.surname || ''}`.trim() || employee.email || 'Pracownik';

/** Przypisanie pracownika (zarządzanie wiadomościami) — jak „Przypisz” w CRM i na Macu. */
export function AssignSheet({ message, notice, onClose, onSaved }: {
  message: MailItem | null; notice: Notice; onClose: () => void; onSaved: () => void;
}) {
  const [employees, setEmployees] = useState<MailEmployee[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    if (!message) return;
    let active = true;
    setEmployees(null);
    setProblem('');
    setSelected(message.assigned_to || null);
    mailEmployees(true)
      .then((list) => { if (active) setEmployees(list); })
      .catch((cause: unknown) => { if (active) setProblem(cause instanceof Error ? cause.message : 'Nie udało się pobrać pracowników.'); });
    return () => { active = false; };
  }, [message]);

  if (!message) return null;
  const save = async (assignee: string | null) => {
    const result = await notice.run(assignee ? 'Przypisywanie…' : 'Usuwanie przypisania…', () => assignMail(message, assignee));
    if (result) {
      notice.notify(result.message || 'Zapisano');
      onSaved();
    }
  };
  return (
    <Sheet
      visible
      title="Przypisz pracownika"
      subtitle={message.subject || '(bez tematu)'}
      onClose={onClose}
      footer={(
        <>
          {message.assigned_to ? (
            <TouchableOpacity onPress={() => void save(null)} style={kit.secondary} disabled={Boolean(notice.busy)}>
              <Text style={kit.dangerText}>Usuń przypisanie</Text>
            </TouchableOpacity>
          ) : null}
          <View style={kit.flex} />
          <SheetActions onCancel={onClose} onConfirm={() => void save(selected)} label="Przypisz" disabled={!selected || selected === message.assigned_to}
            saving={Boolean(notice.busy)} />
        </>
      )}
    >
      {problem ? <Text style={kit.warningText}>{problem}</Text> : null}
      {!employees && !problem ? <ActivityIndicator color={colors.primary.gold} /> : null}
      {employees ? (
        <SelectList
          options={employees.map((employee) => ({ id: employee.id, label: fullName(employee), detail: employee.email || undefined }))}
          selected={selected ? [selected] : []}
          onToggle={(id) => setSelected(id)}
          searchable
          emptyText="Brak pracowników z dostępem do wiadomości."
        />
      ) : null}
      {message.type === 'received' ? <Text style={kit.muted}>Kolejne wiadomości w tym wątku trafią do wybranej osoby.</Text> : null}
    </Sheet>
  );
}

const PRIORITIES = [
  { id: 'low', label: 'Niski' },
  { id: 'medium', label: 'Średni' },
  { id: 'high', label: 'Wysoki' },
  { id: 'urgent', label: 'Pilny' },
] as const;
type Priority = (typeof PRIORITIES)[number]['id'];

/** Zadanie z wiadomości (tytuł, opis, priorytet, termin, osoba) — jak „Utwórz zadanie” w CRM i na Macu. */
export function TaskSheet({ message, notice, onClose, onCreated }: {
  message: MailItem | null; notice: Notice; onClose: () => void; onCreated: (taskId: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<Priority>('high');
  const [day, setDay] = useState('');
  const [assignee, setAssignee] = useState('');
  const [employees, setEmployees] = useState<MailEmployee[]>([]);

  useEffect(() => {
    if (!message) return;
    let active = true;
    setTitle((message.subjectLabel || message.subject || 'Wiadomość').slice(0, 200));
    setDescription([`Od: ${message.from}`, message.preview ? `\n${message.preview}` : ''].join(''));
    setPriority('high');
    setDay('');
    setAssignee('');
    mailEmployees(false).then((list) => { if (active) setEmployees(list); }).catch(() => undefined);
    return () => { active = false; };
  }, [message]);

  if (!message) return null;
  const create = async () => {
    const result = await notice.run('Tworzenie zadania…', () => createMailTask(message, {
      title: title.trim(), description, priority, dueDate: day || null, assignee: assignee || null,
    }));
    if (result) {
      notice.notify(result.message || 'Utworzono zadanie z wiadomości');
      onCreated(result.id);
    }
  };
  return (
    <Sheet
      visible
      title="Utwórz zadanie"
      subtitle={senderName(message.from)}
      onClose={onClose}
      footer={<SheetActions onCancel={onClose} onConfirm={() => void create()} label="Utwórz zadanie" disabled={!title.trim()} saving={Boolean(notice.busy)} />}
    >
      <Label>Tytuł</Label>
      <TextInput value={title} onChangeText={setTitle} style={kit.input} placeholder="Tytuł zadania" placeholderTextColor={ink(0.35)} maxLength={200} />
      <Label>Opis</Label>
      <TextInput value={description} onChangeText={setDescription} multiline style={[kit.input, kit.multiline]} placeholder="Opis (opcjonalnie)"
        placeholderTextColor={ink(0.35)} />
      <Label>Priorytet</Label>
      <Segmented value={priority} onChange={setPriority} options={PRIORITIES} />
      <Label>Termin</Label>
      <View style={kit.row}>
        <View style={kit.flex}><DayField value={day} onChange={setDay} placeholder="Bez terminu" /></View>
        {day ? <TouchableOpacity onPress={() => setDay('')} style={kit.iconButton} accessibilityLabel="Usuń termin"><Feather name="x" size={16} color={colors.text.secondary} /></TouchableOpacity> : null}
      </View>
      <Label>Osoba odpowiedzialna</Label>
      <SelectField value={assignee} onChange={setAssignee} placeholder="Bez przypisania"
        options={[{ id: '', label: 'Bez przypisania' }, ...employees.map((employee) => ({ id: employee.id, label: fullName(employee) }))]} />
    </Sheet>
  );
}

/** Powiązanie wiadomości z istniejącym zapytaniem (wyszukiwanie po tytule; cała konwersacja albo ta wiadomość). */
export function InquiryLinkSheet({ message, notice, onClose, onLinked }: {
  message: MailItem | null; notice: Notice; onClose: () => void; onLinked: (inquiryId: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Array<{ id: string; title: string }> | null>(null);
  const [selected, setSelected] = useState('');
  const [thread, setThread] = useState(true);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    if (!message) return;
    setQuery('');
    setSelected('');
    setThread(true);
    setProblem('');
    setResults(null);
  }, [message]);

  useEffect(() => {
    if (!message) return;
    let active = true;
    const timer = setTimeout(() => {
      mailInquiries(query.trim())
        .then((list) => { if (active) { setResults(list); setProblem(''); } })
        .catch((cause: unknown) => { if (active) setProblem(cause instanceof Error ? cause.message : 'Nie udało się pobrać zapytań.'); });
    }, query ? 300 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [message, query]);

  if (!message) return null;
  const link = async () => {
    const result = await notice.run('Zapisuję powiązanie…', () => linkMailInquiry(message, selected, thread));
    if (result) {
      notice.notify(result.message || 'Konwersacja została powiązana z zapytaniem.');
      onLinked(result.id || selected);
    }
  };
  return (
    <Sheet
      visible
      title="Powiąż z zapytaniem"
      subtitle={message.subject || '(bez tematu)'}
      onClose={onClose}
      footer={<SheetActions onCancel={onClose} onConfirm={() => void link()} label="Powiąż" disabled={!selected} saving={Boolean(notice.busy)} />}
    >
      <TextInput value={query} onChangeText={setQuery} style={kit.input} placeholder="Szukaj zapytania po tytule…" placeholderTextColor={ink(0.35)}
        autoCorrect={false} returnKeyType="search" />
      {problem ? <Text style={kit.warningText}>{problem}</Text> : null}
      {!results && !problem ? <ActivityIndicator color={colors.primary.gold} /> : null}
      {results ? (
        <SelectList options={results.map((item) => ({ id: item.id, label: item.title }))} selected={selected ? [selected] : []}
          onToggle={setSelected} searchable={false} emptyText="Nie znaleziono zapytań." />
      ) : null}
      <View style={kit.wrap}>
        <Chip label="Cała konwersacja" active={thread} onPress={() => setThread(true)} />
        <Chip label="Tylko ta wiadomość" active={!thread} onPress={() => setThread(false)} />
      </View>
      <Text style={kit.muted}>Cała konwersacja obejmuje też kolejne odpowiedzi w tym wątku.</Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  menu: {
    backgroundColor: colors.background.elevated, borderTopLeftRadius: borderRadius.xl, borderTopRightRadius: borderRadius.xl,
    paddingTop: spacing.md, paddingHorizontal: spacing.md, maxWidth: 640, width: '100%', alignSelf: 'center',
  },
  menuTitle: { fontSize: typography.fontSizes.sm, color: colors.text.tertiary, paddingHorizontal: spacing.sm, paddingBottom: spacing.sm },
  menuDetails: { gap: 6, paddingHorizontal: spacing.sm, paddingBottom: spacing.sm },
  menuDetail: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  menuDetailText: { flex: 1, fontSize: typography.fontSizes.sm, lineHeight: 19, color: colors.text.secondary },
  menuRow: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border.default },
  menuText: { fontSize: typography.fontSizes.md, color: colors.text.primary },
  menuCancel: { justifyContent: 'center' },
  menuCancelText: { flex: 1, textAlign: 'center', fontSize: typography.fontSizes.md, color: colors.text.secondary, fontWeight: typography.fontWeights.semibold },
});
