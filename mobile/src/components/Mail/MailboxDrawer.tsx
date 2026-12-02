import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import SidePanel, { PanelIcon, PanelRow, PanelSection, panelCountLabel } from '../SidePanel';
import ReorderableList from '../ReorderableList';
import { colors, spacing, typography } from '../../theme';
import type { MailAccount, MailInfo } from '../../lib/mailApi';

/*
 * Panel skrzynek i folderów poczty (jak w Edison Mail i lista skrzynek w CRM / na Macu) — wysuwany z lewej przyciskiem obok
 * wyszukiwarki (`SidePanel`). „Wszystkie skrzynki” i każda skrzynka z liczbą nieprzeczytanych (wyciszona — przekreślony
 * dzwonek), foldery (Odebrane z nieprzeczytanymi, Wysłane, Wszystkie, Spam, Kosz, Formularze WWW), „Kolejność” — przeciąganie
 * skrzynek (ta sama kolejność w CRM i na Macu), „Ustawienia skrzynek” (ukrywanie i powiadomienia).
 */

type FeatherName = React.ComponentProps<typeof Feather>['name'];

export type MailScreenFolder = 'received' | 'sent' | 'all' | 'spam' | 'trash' | 'forms';

export const MAIL_SCREEN_FOLDERS: Array<{ id: MailScreenFolder; label: string; icon: FeatherName }> = [
  { id: 'received', label: 'Odebrane', icon: 'inbox' },
  { id: 'sent', label: 'Wysłane', icon: 'send' },
  { id: 'all', label: 'Wszystkie', icon: 'mail' },
  { id: 'spam', label: 'Spam', icon: 'slash' },
  { id: 'trash', label: 'Kosz', icon: 'trash-2' },
  { id: 'forms', label: 'Formularze WWW', icon: 'file-text' },
];

/** Inicjały skrzynki do znaczka: „BIURO-MAVINCI” → „BM”, „Mateusz” → „M”, „biuro@firma.pl” → „B”. */
export function mailboxInitials(name: string): string {
  const words = (name || '').split('@')[0].split(/[\s\-_.]+/).filter(Boolean);
  return words.slice(0, 2).map((word) => word.charAt(0)).join('').toLocaleUpperCase('pl-PL') || '@';
}

/** Liczba nieprzeczytanych na plakietce (powyżej 99 — „99+”). */
export const mailUnreadBadge = panelCountLabel;

/** Nieprzeczytane we wszystkich widocznych skrzynkach (bez ukrytych — jak liczniki w CRM). */
export const mailboxesUnread = (info: MailInfo | null, boxes: MailAccount[]) =>
  boxes.reduce((sum, box) => sum + (info?.unread.byAccount[box.id] || 0), 0);

/** Znaczek skrzynki — inicjały w kółku (wybrana: złote tło). */
export function MailboxMark({ name, size = 34, active = false }: { name: string; size?: number; active?: boolean }) {
  return (
    <View style={[styles.mark, { width: size, height: size, borderRadius: size / 2 }, active && styles.markActive]}>
      <Text style={[styles.markText, { fontSize: Math.round(size * 0.38) }, active && styles.markTextActive]} numberOfLines={1}>
        {mailboxInitials(name)}
      </Text>
    </View>
  );
}

/** Znaczek z ikoną (np. „Wszystkie skrzynki”) — ten sam kształt co `MailboxMark`. */
export function MailboxIconMark({ icon, size = 34, active = false }: { icon: FeatherName; size?: number; active?: boolean }) {
  return (
    <View style={[styles.mark, { width: size, height: size, borderRadius: size / 2 }, active && styles.markActive]}>
      <Feather name={icon} size={Math.round(size * 0.48)} color={active ? colors.background.primary : colors.primary.gold} />
    </View>
  );
}

type Props = {
  visible: boolean;
  onClose: () => void;
  info: MailInfo | null;
  boxes: MailAccount[];
  /** Wybrana skrzynka (`all` — wszystkie). */
  account: string;
  folder: MailScreenFolder;
  onSelectAccount: (id: string) => void;
  onSelectFolder: (folder: MailScreenFolder) => void;
  /** Nowa kolejność skrzynek (identyfikatory widocznych skrzynek). */
  onReorder: (ids: string[]) => void;
  /** Błąd zapisu kolejności (pokazany w panelu). */
  orderError?: string | null;
  onOpenSettings: () => void;
};

export default function MailboxDrawer({
  visible, onClose, info, boxes, account, folder, onSelectAccount, onSelectFolder, onReorder, orderError, onOpenSettings,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [dragging, setDragging] = useState(false);

  // Po zamknięciu panelu tryb kolejności się kończy.
  useEffect(() => {
    if (!visible) setEditing(false);
  }, [visible]);

  const unread = info?.unread.byAccount || {};
  const total = mailboxesUnread(info, boxes);
  const muted = new Set(info?.mutedMailboxIds || []);
  const mailView = folder !== 'forms';
  const selectedBox = account === 'all' || boxes.some((box) => box.id === account) ? account : 'all';
  const inboxCount = selectedBox === 'all' ? total : unread[selectedBox] || 0;
  const formsCount = info?.hasContactFormAccess ? info.unread.contactForm || 0 : 0;
  const canReorder = boxes.length > 1;

  const move = (from: number, to: number) => {
    const next = [...boxes];
    const [moved] = next.splice(from, 1);
    if (!moved) return;
    next.splice(to, 0, moved);
    onReorder(next.map((box) => box.id));
  };

  const boxDetail = (box: MailAccount) =>
    box.email_address && box.email_address.toLowerCase() !== box.account_name.toLowerCase() ? box.email_address : null;
  const mutedMark = (id: string) =>
    muted.has(id) ? <Feather name="bell-off" size={12} color={colors.text.tertiary} accessibilityLabel="Wyciszona" /> : null;

  return (
    <SidePanel visible={visible} onClose={onClose} title="Poczta" label="panel skrzynek" scrollEnabled={!dragging}>
      <PanelSection
        title="Skrzynki"
        action={canReorder ? (editing ? 'Gotowe' : 'Kolejność') : null}
        onAction={() => setEditing((current) => !current)}
      />
      {orderError ? <Text style={styles.error}>{orderError}</Text> : null}
      {boxes.length === 0 ? (
        <Text style={styles.hint}>Brak skrzynek. Sprawdź Ustawienia skrzynek.</Text>
      ) : editing ? (
        <>
          <Text style={styles.hint}>Przeciągnij skrzynkę za uchwyt. Ta sama kolejność jest w CRM i na Macu.</Text>
          <ReorderableList
            items={boxes}
            keyOf={(box) => box.id}
            onMove={move}
            onDragChange={setDragging}
            renderItem={(box, _index, handle) => (
              <PanelRow
                leading={<MailboxMark name={box.account_name} />}
                label={box.account_name}
                detail={boxDetail(box)}
                mark={mutedMark(box.id)}
                trailing={handle}
              />
            )}
          />
        </>
      ) : (
        <>
          {boxes.length > 1 ? (
            <PanelRow
              leading={<MailboxIconMark icon="layers" active={mailView && selectedBox === 'all'} />}
              label="Wszystkie skrzynki"
              count={total}
              selected={mailView && selectedBox === 'all'}
              onPress={() => onSelectAccount('all')}
              accessibilityLabel={`Wszystkie skrzynki${total ? `, nieprzeczytane: ${total}` : ''}`}
            />
          ) : null}
          {boxes.map((box) => {
            const selected = mailView && (selectedBox === box.id || (boxes.length === 1 && selectedBox === 'all'));
            const count = unread[box.id] || 0;
            return (
              <PanelRow
                key={box.id}
                leading={<MailboxMark name={box.account_name} active={selected} />}
                label={box.account_name}
                detail={boxDetail(box)}
                count={count}
                selected={selected}
                mark={mutedMark(box.id)}
                onPress={() => onSelectAccount(box.id)}
                accessibilityLabel={`${box.account_name}${count ? `, nieprzeczytane: ${count}` : ''}${muted.has(box.id) ? ', wyciszona' : ''}`}
              />
            );
          })}
        </>
      )}

      <PanelSection title="Foldery" />
      {MAIL_SCREEN_FOLDERS.map((entry) => {
        const selected = folder === entry.id;
        const count = entry.id === 'received' ? inboxCount : entry.id === 'forms' ? formsCount : 0;
        return (
          <PanelRow
            key={entry.id}
            leading={<PanelIcon name={entry.icon} active={selected} />}
            label={entry.label}
            count={count}
            selected={selected}
            onPress={() => onSelectFolder(entry.id)}
            accessibilityLabel={`${entry.label}${count ? `, nieprzeczytane: ${count}` : ''}`}
          />
        );
      })}

      <View style={styles.divider} />
      <PanelRow
        leading={<PanelIcon name="settings" />}
        label="Ustawienia skrzynek"
        detail="Ukrywanie skrzynek i powiadomienia"
        onPress={onOpenSettings}
      />
    </SidePanel>
  );
}

const styles = StyleSheet.create({
  error: { fontSize: typography.fontSizes.xs, color: colors.status.error, lineHeight: 17, paddingHorizontal: spacing.sm, paddingBottom: spacing.xs },
  hint: { fontSize: typography.fontSizes.xs, color: colors.text.tertiary, lineHeight: 17, paddingHorizontal: spacing.sm, paddingBottom: spacing.xs },
  mark: {
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.primary.gold + '1F', borderWidth: 1, borderColor: colors.primary.gold + '59',
  },
  markActive: { backgroundColor: colors.primary.gold, borderColor: colors.primary.gold },
  markText: { color: colors.primary.gold, fontWeight: typography.fontWeights.semibold },
  markTextActive: { color: colors.background.primary },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border.default, marginVertical: spacing.sm, marginHorizontal: spacing.sm },
});
